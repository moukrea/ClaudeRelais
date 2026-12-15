//! Disposable dashboard data used by screenshot and rendering tests. Keep it
//! behind a separate local profile and use the same transitions as real work.
use super::*;
use crate::client::Client;
fn member(c: &Client, account: &str, label: &str, projects: &[&str]) -> Result<V> {
    let invite = c.admin("invite", json!({"account":account}))?;
    let profile = c.post(
        "/api/auth/enroll",
        &json!({"code":invite["code"],"label":label}),
    )?;
    for p in projects {
        c.admin(
            "grant",
            json!({"account":account,"project":p,"role":"member"}),
        )?;
    }
    let mut m = c.clone();
    m.profile = profile;
    m.me()
}
pub(crate) fn populate(c: &Client) -> Result<()> {
    check!(
        c.local() && c.me()?["projects"].list().is_empty(),
        400,
        "Local demo only"
    );
    for (id, name, summary) in [
        (
            "atlas",
            "Atlas",
            l(
                "Web application and navigation.",
                "Application web et parcours de navigation.",
            ),
        ),
        (
            "courrier",
            l("Courier", "Courrier"),
            l(
                "Team notification delivery.",
                "Distribution des notifications de l’équipe.",
            ),
        ),
        (
            "prisme",
            l("Prism", "Prisme"),
            l("Shared component library.", "Bibliothèque de composants."),
        ),
        (
            "registre",
            l("Registry", "Registre"),
            l("Data service.", "Service de données."),
        ),
    ] {
        let space = if id == "registre" {
            "Services"
        } else {
            l("Studio", "Atelier")
        };
        c.admin(
            "project",
            json!({"project":id,"name":name,"summary":summary,"spaces":[space]}),
        )?;
    }
    let developer = member(c, "sacha", l("Laptop", "Portable"), &["prisme", "courrier"])?;
    let lead = member(c, "ines", l("Desktop", "Bureau"), &["registre", "atlas"])?;
    let owner = c.me()?;
    let mut db = db(&c.db())?;
    let tx = db.transaction()?;
    for (project, title, kind, minutes) in [
        (
            "prisme",
            l(
                "Add compact variants to the picker",
                "Ajouter les variantes compactes du sélecteur",
            ),
            "done",
            14400,
        ),
        (
            "atlas",
            l(
                "Adapt navigation for small screens",
                "Adapter la navigation aux petits écrans",
            ),
            "open",
            4320,
        ),
        (
            "courrier",
            l(
                "Make reading reminders optional",
                "Rendre les rappels de lecture optionnels",
            ),
            "open",
            1140,
        ),
        (
            "registre",
            l(
                "Remove duplicates from imported records",
                "Dédupliquer les entrées importées",
            ),
            "waiting",
            240,
        ),
        (
            "prisme",
            l(
                "Align search field states",
                "Aligner les états du champ de recherche",
            ),
            "work",
            39,
        ),
        (
            "courrier",
            l(
                "Check the unsubscribe link",
                "Vérifier le lien de désinscription",
            ),
            "approval",
            12,
        ),
        (
            "atlas",
            l(
                "Keep filters when reopening a view",
                "Conserver les filtres à la réouverture",
            ),
            "work",
            2,
        ),
    ] {
        let user = if kind == "approval" || project == "atlas" && kind == "work" {
            &owner
        } else if matches!(project, "registre" | "atlas") {
            &lead
        } else {
            &developer
        };
        let mut at = now() - minutes * 60000 - 30000;
        let mut record = |t: &V, action: &str, body: V| -> Result<V> {
            at += 5000;
            let data = body.with(json!({"rev":t["rev"]})).compact();
            Ok(tickets::change(
                &tx,
                user["projects"].list(),
                &user["actor"],
                action,
                &data,
                t["id"].as_str(),
                at,
            )?["ticket"]
                .take())
        };
        let mut t = record(
            &V::Null,
            "create",
            json!({"project":project,"title":title,"scope":["src"],"origin":"demo","criteria":format!("{title}{}",l(". Add a test for this case and keep existing tests green.",". Les tests existants restent verts et le cas est couvert.")),
            "topic":l("User experience","Expérience utilisateur"),"proof":"regression","route":if kind=="approval"{"express"}else{"delegated"}}),
        )?;
        if kind == "open" {
            continue;
        }
        t = record(&t, "claim", json!({"session":uid()}))?;
        t = record(
            &t,
            "plan",
            json!({"text":l("Read the current implementation, cover the edge case and verify the other flows.","Lire le comportement existant, couvrir le cas limite et vérifier les autres parcours.")}),
        )?;
        if kind == "work" {
            let n = if project == "atlas" { 1 } else { 3 };
            record(
                &t,
                "usage",
                json!({"role":"worker","usage":empty_usage().with(json!({"requests":5*n,"input":180*n,"output":1740*n,"read":38940*n,"write60":8420*n,"peak":21421*n,"usd":0.11*n as f64}))}),
            )?;
            continue;
        }
        if kind == "waiting" {
            record(
                &t,
                "ask",
                json!({"text":l("Which record should we keep if two versions differ?","Quel enregistrement garder quand deux versions diffèrent ?"),
                "choices":[l("The latest version","Le plus récent"),l("The first import","Le premier importé")],
                "recommendation":l("Keep the latest version to preserve corrections.","Le plus récent, pour conserver les corrections.")}),
            )?;
            continue;
        }
        if kind == "done" {
            t = record(
                &t,
                "ask",
                json!({"text":l("Which size should mobile keep?","Quel format conserver sur mobile ?"),"choices":["Compact","Standard"],
                "recommendation":l("Compact, to keep both actions visible.","Compact, pour conserver les deux actions."),"audience":"holder"}),
            )?;
            t = record(&t, "answer", json!({"text":"Compact"}))?;
            t = record(&t, "resume", json!({"session":uid()}))?;
        }
        let approval = kind == "approval";
        let usage = if approval {
            json!({"requests":1,"input":2,"output":319,"read":2190,"write5":715,"peak":3226,"usd":0.0104})
        } else {
            json!({"requests":8,"input":402,"output":2238,"read":80400,"write5":15209,"peak":20100,"usd":0.14})
        };
        t = record(
            &t,
            "usage",
            json!({"role":if approval{"patch"}else{"worker"},"usage":empty_usage().with(usage)}),
        )?;
        let findings = if approval {
            vec![l(
                "The second reminder template omits the deadline.",
                "Le gabarit du second rappel omet la date limite.",
            )]
        } else {
            vec![]
        };
        let assumptions = if approval {
            vec![l(
                "The link should stay valid for a week.",
                "Le lien doit rester valable pendant une semaine.",
            )]
        } else {
            vec![]
        };
        t = record(
            &t,
            "submit",
            json!({"sha":"aed42bc9097e3ca9c64fc7584d903d0f9e79c8f2","base":"ed8cfd274f33b2a7532758cb7a1ab5b15a74cde5",
            "files":["src/interface.ts"],"gates":["check","regression"],"findings":findings,"assumptions":assumptions,
            "summary":l("Regression checks passed.","Les contrôles de régression sont verts."),"complete":true}),
        )?;
        if kind == "done" {
            record(
                &t,
                "land",
                json!({"sha":t["evidence"]["sha"],"delivery":format!("relais/{project}/integration")}),
            )?;
        }
    }
    tx.commit()?;
    signal(&c.db());
    Ok(())
}
