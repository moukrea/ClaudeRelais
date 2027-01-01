use super::*;
use crate::{client, config::*};

pub(super) fn configure(o: &Opts) -> Result<V> {
    let state = machine()?;
    let label = validate(o.get("label").unwrap_or(state.s("label")), 64, 1)?;
    let dir = home()?;
    private_dir(&dir)?;
    let mut next = json!({"label":label,"dedicated":false});
    if !o.has("standard") {
        eprintln!("{}",tr("Dedicated machines only. Every Relais session will use --dangerously-skip-permissions. Claude can modify files and use this device’s credentials without asking. Git checks do not isolate the session."));
        let accepted=o.has("dedicated")&&o.has("accept")||
            (io::stdin().is_terminal()&&ask(tr("Type DEDICATED MACHINE to accept, or press Enter to keep standard permissions · "))?==tr("DEDICATED MACHINE"));
        check!(
            accepted,
            400,
            "No changes made. Run setup --standard to use standard permissions."
        );
        next.merge(json!({"dedicated":true,"acceptedAt":chrono::Utc::now().to_rfc3339()}));
    }
    write_kept(dir.join("machine.json"), &next)?;
    machine()
}
pub(super) fn login(o: &Opts) -> Result<V> {
    let url = origin(o.need(0, "Worker URL")?)?;
    let name = slug(o.get("profile").unwrap_or("cloud"))?;
    check!(name != "local", 400, "Reserved profile name");
    let state = State::named(name)?;
    let file = state.profile_path();
    let identity = state.root.join("identity.json");
    check!(
        !file.exists(),
        409,
        "Profile already exists. Use profile use or choose a new name."
    );
    let expected = read_settings(&identity, V::Null)?;
    check!(
        expected.is_null() || expected["url"] == url,
        409,
        "This profile uses a different URL. Choose another profile name."
    );
    check!(
        expected.is_object() || files(&state.root)?.is_empty(),
        409,
        "This profile has local data with no verifiable identity. Choose another profile name."
    );
    let account = if o.has("bootstrap") {
        Some(slug(o.s("account"))?)
    } else {
        None
    };
    let secret = if io::stdin().is_terminal() {
        rpassword::prompt_password(tr("Code or secret (hidden) · "))?
    } else {
        stdin(200000)?
    };
    let result = client::login(&url, &secret, account, o.get("label"), &expected)?;
    state.protect()?;
    write_kept(
        identity,
        &json!({"url":url,"account":result["account"],"instance":result["instance"]}),
    )?;
    write_kept(file, &result)?;
    select(name)?;
    Ok(json!({"profile":name,"url":url,"device":result["device"]}))
}
pub(super) fn profiles(o: &Opts) -> Result<V> {
    let cwd = env::current_dir()?;
    match o.arg(0) {
        "pin" | "unpin" => {
            let apply = o.arg(0) == "pin";
            check!(
                o.args.len() <= if apply { 2 } else { 1 },
                400,
                "Use profile pin [NAME] or profile unpin."
            );
            let profile = if apply {
                Some(if o.args.len() > 1 {
                    slug(o.arg(1))?.to_owned()
                } else {
                    State::here()?.name
                })
            } else {
                None
            };
            apply_pin(&pin_plan(&cwd, profile.as_deref())?)
        }
        "use" => {
            select(o.arg(1))?;
            let active = State::here()?.name;
            let mut r = json!({"active":active});
            if active != default_profile()? {
                r.merge(
                    json!({"defaultProfile":default_profile()?,"pinnedAt":pinned(&cwd)?["path"]})
                        .compact(),
                )
            }
            Ok(r)
        }
        _ => {
            let mut names = vec!["local".to_owned()];
            for dir in files(home()?.join("profiles"))? {
                if let Some(name) = dir.file_name().and_then(|n| n.to_str()) {
                    if name != "local" && dir.is_dir() && slug(name).is_ok() {
                        names.push(name.to_owned())
                    }
                }
            }
            let pin = pinned(&cwd)?;
            let active = State::here()?.name;
            let default = default_profile()?;
            let mut out = vec![];
            for name in names {
                let p = read_settings(State::named(&name)?.profile_path(), V::Null)?;
                let url = p["url"].as_str().unwrap_or(if name == "local" {
                    "SQLite"
                } else {
                    tr("Signed out")
                });
                out.push(json!({"name":name,"url":url,"active":name==active,"defaultProfile":name==default,"pinnedAt":if pin["profile"]==name{pin.s("path")}else{""}}))
            }
            Ok(V::Array(out))
        }
    }
}
pub(super) fn logout(c: &Client) -> Result<V> {
    check!(
        !c.local(),
        400,
        "The local profile stays available. Switch with profile use."
    );
    if let Err(e) = c.post("/api/auth/logout", &json!({})) {
        if status(&e) != 401 {
            return Err(e);
        }
    }
    fs::remove_file(c.profile_path())?;
    select("local")?;
    Ok(json!(tr("Device signed out and token revoked.")))
}
pub(super) fn manage(c: &Client, o: &Opts) -> Result<V> {
    let cmd=o.need(0,"account, invite, web-code, grant, revoke, devices, accounts, members, project, revoke-device, remove-account, pause, log")?;
    let arg = |k| o.need(k, "account or project");
    let params=match cmd{
        "remove-account"=>{
            check!(o.args.len()==2,400,"Specify just one account to remove.");
            json!({"account":arg(1)?,"apply":o.has("apply")})
        }
        "web-code"|"account"|"invite"=>json!({"account":arg(1)?}),
        "user" if arg(1)?=="add"=>return c.admin("invite",json!({"account":arg(2)?})),
        "grant"=>json!({"account":arg(1)?,"project":arg(2)?,"role":arg(3)?}),
        "revoke"=>json!({"account":arg(1)?,"project":arg(2)?}),
        "revoke-device"=>json!({"device":arg(1)?}),
        "project"|"update-project"=>json!({"project":arg(1)?,"name":o.get("name"),"spaces":o.list("space"),"summary":o.get("summary"),
            "parallel":if o.has("parallel"){json!(o.int("parallel",1,1,8)?)}else{V::Null},
            "approval":o.get("approval"),
            "questions":if o.has("questions"){json!(o.int("questions",2,1,100)?)}else{V::Null}}).compact(),
        "members"=>json!({"project":arg(1)?}),
        // A general pause: nothing is claimed or resumed until --off.
        "pause"=>json!({"on":!o.has("off")}),
        "log"|"accounts"|"devices"=>json!({}),
        _=>bail!("Unknown admin command"),
    };
    let result = c.admin(cmd, params)?;
    if cmd == "pause" && !o.has("json") {
        return Ok(json!(tr(if result.b("paused") {
            super::output::PAUSED
        } else {
            "Pause lifted. Work that waited for it resumes."
        })));
    }
    Ok(result)
}
