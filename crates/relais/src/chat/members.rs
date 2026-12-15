//! Access changes require a separate reply naming the exact account. A delivery
//! confirmation must never grant project access or reveal an invitation.
use super::tools::select;
use super::*;

impl Conversation {
    fn account_plan(&self, b: &V) -> Result<V> {
        let action = b.s("action");
        check!(
            matches!(
                action,
                "account"
                    | "grant"
                    | "revoke"
                    | "invite"
                    | "web-code"
                    | "remove-account"
                    | "revoke-device"
            ),
            400,
            "Unknown account action."
        );
        let invite = matches!(action, "invite" | "web-code");
        check!(
            !invite || !self.c.local(),
            409,
            "Invitations require a shared profile. Local SQLite is private to this device."
        );
        let mut plan = json!({"action":action,"account":slug(b.s("account"))?});
        let scoped = b.has("project") || b.has("role");
        if matches!(action, "grant" | "revoke") || invite && scoped {
            let project = if b.has("project") {
                slug(b.s("project"))?
            } else if self.projects.len() == 1 {
                self.projects[0].s("id")
            } else {
                ""
            };
            check!(
                self.projects
                    .iter()
                    .any(|p| p["id"] == project && p["role"] == "manager"),
                403,
                "Choose a managed project in this folder."
            );
            plan["project"] = json!(project);
            if action != "revoke" {
                check!(
                    matches!(b.s("role"), "reader" | "member" | "manager"),
                    400,
                    "Choose a project role."
                );
                plan["role"] = b["role"].clone()
            }
        } else {
            check!(
                !scoped,
                400,
                "This is an account-wide action. Do not supply a project or a role."
            )
        }
        if action == "revoke-device" {
            plan["device"] = json!(field(&b["device"], 100, 1)?)
        }
        Ok(plan)
    }
    fn inspect_account(&self, p: &V) -> Result<V> {
        let action = p.s("action");
        let account = p.s("account");
        let me = self.c.me()?;
        let actor = &me["actor"];
        let current = actor["account"] == account;
        let manager = me["projects"]
            .list()
            .iter()
            .any(|r| r["id"] == p["project"] && r["role"] == "manager");
        check!(
            !p.has("project") || manager,
            403,
            "Your project access changed. Reopen this conversation."
        );
        if action == "revoke-device" {
            check!(actor.b("admin") || current, 403, "Access denied");
            let devices = self.c.admin("devices", json!({}))?;
            let target = devices
                .list()
                .iter()
                .find(|r| r["id"] == p["device"] && r["account"] == account);
            check!(
                target.is_some() && actor["device"] != p["device"],
                409,
                "Select a different active device of this account."
            );
            return Ok(json!({"device":target}));
        }
        let members = if manager {
            self.c.admin("members", select(p, &["project"]))?
        } else {
            V::Null
        };
        let membership = members.list().iter().find(|r| r["account"] == account);
        let role = membership.map_or("none", |m| m.s("role"));
        if matches!(action, "grant" | "revoke") {
            check!(manager, 403, "Project manager access required.");
            check!(
                action != "revoke" || membership.is_some(),
                409,
                "This account has no membership in the project."
            );
            return Ok(json!({"previousRole":role}));
        }
        if action == "invite" && current && !p.has("project") {
            return Ok(json!({"currentAccount":true}));
        }
        check!(
            actor.b("admin") && !current,
            403,
            "Administrator access required for a different account."
        );
        if action == "remove-account" {
            let before = self.c.admin(action, json!({"account":account}))?;
            return Ok(select(&before,&["claims","projects","credentials"]).with(json!({"permanent":true,"effect":"All projects, invitations and sessions. The account ID stays reserved. Keep history and reassign open work."})));
        }
        let accounts = self.c.admin("accounts", json!({}))?;
        let existing = accounts.list().iter().find(|a| a["id"] == account);
        check!(
            existing.is_none_or(|a| !a.b("admin") && a.i("admin") == 0),
            403,
            "The administrator account is protected."
        );
        check!(
            action != "account" || existing.is_none(),
            409,
            "This account already exists."
        );
        check!(
            action != "web-code" || existing.is_some() || p.has("role"),
            409,
            "Choose a project and role for this new dashboard account."
        );
        let mut before =
            json!({"createAccount":existing.is_none(),"previousRole":manager.then_some(role)})
                .compact();
        if action != "account" {
            let invite = action == "invite";
            before.merge(json!({"durationMinutes":if invite{15}else{5},"access":if invite{"A new CLI device receives all roles on the account."}else{"The dashboard can read every project of this account."},
                "roleChange":(existing.is_some()&&manager&&p["role"]!=role).then_some(true)}).compact())
        }
        Ok(before)
    }
    fn apply_access(&mut self, plan: &V, snapshot: &V) -> Result<V> {
        let action = plan.s("action");
        let account = plan.s("account");
        if !matches!(action, "invite" | "web-code") {
            let mut params = select(plan, &["account", "project", "role", "device"]);
            if action == "remove-account" {
                params["apply"] = json!(true)
            }
            let result = self.c.admin(action, params)?;
            return Ok(plan
                .clone()
                .with(json!({"completed":[action]}))
                .with(select(&result, &["removed", "claims"])));
        }
        let mut completed = vec![];
        let result = (|| -> Result<V> {
            if snapshot.b("createAccount") {
                self.c.admin("account", json!({"account":account}))?;
                completed.push("account")
            }
            if plan.has("project") && plan.has("role") {
                self.c
                    .admin("grant", select(plan, &["account", "project", "role"]))?;
                completed.push("grant")
            }
            let r = self.c.admin(action, json!({"account":account}))?;
            check!(
                r["code"].is_string() && r["id"].is_string() && r["expires"].is_number(),
                409,
                "Invalid invitation response."
            );
            let Some(display) =
                self.views
                    .reveal(&self.c, action, account, r.s("code"), r.i("expires"))
            else {
                self.c.admin("revoke-device", json!({"device":r["id"]}))?;
                bail!("No private display available. The unused code was revoked.");
            };
            completed.push(action);
            Ok(plan.clone().with(json!({"completed":completed,"display":display,"expires":r["expires"],
                "notice":"The private code goes to the user only. Never ask them to paste it here. They share it themselves."})))
        })();
        match result{
            Err(e) if !completed.is_empty()=>Ok(plan.clone().with(json!({"completed":completed,"error":e.to_string(),"notice":"Partial change. Inspect the account before retrying."}))),
            r=>r
        }
    }
    pub(super) fn access(&mut self, b: &V) -> Result<V> {
        let turn = self.latest()?;
        let action = b.s("action");
        if matches!(action, "accounts" | "devices") {
            let account = b["account"].as_str().map(slug).transpose()?;
            let offset = if b.has("offset") {
                integer(&b["offset"], 0, 10_000_000)? as usize
            } else {
                0
            };
            let data = self.c.admin(action, json!({}))?;
            let key = if action == "devices" { "account" } else { "id" };
            let rows = data
                .list()
                .iter()
                .filter(|r| account.is_none_or(|name| r[key] == name))
                .collect::<Vec<_>>();
            let entries = rows
                .iter()
                .skip(offset)
                .take(15)
                .map(|r| {
                    let mut v = (*r).clone();
                    if action == "devices" {
                        v["current"] = json!(r["id"] == self.c.profile["device"])
                    }
                    v
                })
                .collect::<Vec<_>>();
            return Ok(json!({"total":rows.len(),"entries":entries}));
        }
        self.check(&turn)?;
        let p = &self.pending_access;
        if action == "confirm" {
            check!(
                p.is_object()
                    && p["turn"] == turn["previous"]
                    && (0..300000).contains(&(now() - p.i("at"))),
                409,
                "Preview access again, then wait for a new message."
            );
            check!(
                b.as_object().is_some_and(|o| o.len() == 1),
                400,
                "Confirm only the previewed action without new arguments."
            );
            let phrases = if p["plan"]["action"] == "remove-account" {
                ["supprime le compte", "delete account", "remove account"]
            } else {
                ["je confirme pour", "confirm for", "i confirm for"]
            };
            check!(
                phrases
                    .iter()
                    .any(|s| ["", ".", "!"].iter().any(|tail| turn["accessHash"]
                        == key_for(&format!("{s} {}{tail}", p["plan"].s("account"))))),
                403,
                "A separate explicit confirmation naming the account is required."
            );
            let snapshot = self.inspect_account(&p["plan"])?;
            check!(
                snapshot == p["snapshot"],
                409,
                "Access changed. Preview the operation again."
            );
            self.consume(&turn, "access")?;
            let saved = self.pending_access.take();
            return self.apply_access(&saved["plan"], &snapshot);
        }
        let plan = self.account_plan(b)?;
        let before = self.inspect_account(&plan)?;
        self.check(&turn)?;
        check!(
            p["turn"] != turn["nonce"] || p["plan"] == plan,
            409,
            "Present one account change per message."
        );
        self.pending_access =
            json!({"turn":turn["nonce"],"at":now(),"plan":plan,"snapshot":before});
        let remove = action == "remove-account";
        let account = plan.s("account");
        Ok(plan.clone().with(json!({"preview":true,"before":before,
            "confirmation":{"fr":format!("{}{}",if remove{"Supprime le compte "}else{"Je confirme pour "},account),
                            "en":format!("{}{}",if remove{"Delete account "}else{"Confirm for "},account)},
            "reply":"State the exact change, role and affected account. Ask the user for the confirmation sentence in their language. Wait for a new message, then call access with action=confirm alone."})))
    }
}
