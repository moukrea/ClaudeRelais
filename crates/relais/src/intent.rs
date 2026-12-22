//! Derive a small set of capabilities from the user's latest message.
//! No tool can supply the words that authorize its own side effects.
use crate::common::*;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

pub(crate) fn dispatch_order(text: &str) -> bool {
    re!(r"(?i)^\s*(?:confie|délègue|delegue|delegate|express)[ \t]*:\s*\S").is_match(text)
}
pub(crate) fn subject_key(text: &str) -> String {
    let folded = text.nfkc().collect::<String>().to_lowercase();
    let stripped = re!(r"^(?:le|la|les|the) ").replace(folded.trim(), "");
    key_for(&re!(r"\s+").replace_all(&stripped, " "))
}
fn addressed_reply(text: &str) -> V {
    let Some(c)=re!(r"(?i)^(?:réponds?|reponds?|reply|answer)\s+([1-4])\s+(?:à|a|to|for)\s+(?:(?:la question sur|the question about)\s+)?([^?!\r\n]{1,180}?)\.?$").captures(text)else{return V::Null};
    json!({"index":c[1].as_bytes()[0]-b'1',"subject":subject_key(&c[2])})
}
/// An order not to start, in one clause of the message. What the work must
/// leave alone ("do not change the API", "a read-only field", "the button is
/// not yet aligned") is part of the request, and refuses nothing.
fn refusal(text: &str) -> bool {
    // "Read-only" speaks of the whole message at one of its ends, of a field elsewhere.
    re!(r"^(?:(?:stay|reste) )?(?:en )?(?:read[- ]only|lecture seule) ?[.,;:]|(?:^|[.,;:(] ?)(?:(?:stay|reste) )?(?:en )?(?:read[- ]only|lecture seule)[.!) ]*$").is_match(text)
        || re!(r"[.,;:!?()>*]+|\b(?:et|mais|puis|alors|stp|and|but|so|then|please)\b")
        .split(text)
        .map(|clause| clause.trim_matches([' ', '-']))
        .any(|clause| {
            [
                re!(r"^(?:surtout )?(?:ne |n')?(?:lance|confie|delegue|execute|demarre|implemente|code|reprends|relance|publie)\w* (?:surtout |absolument )?(?:rien|aucun|pas(?: (?:ca|cela|(?:le |ce |de )?ticket|la tache|l'agent|d'agent|le travail))?(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$))"),
                re!(r"^(?:surtout )?(?:ne |n')?(?:modifie|fais|change|touche|corrige)\w* (?:surtout |absolument )?(?:a )?(?:rien|pas|aucun fichier)(?: (?:ca|cela|le code|(?:les? |aux? |de )?fichiers?|le depot|de correction))?(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$)"),
                re!(r"^(?:surtout )?ne (?:pas|rien) (?:lancer|modifier|deleguer|executer|faire|changer|demarrer|implementer|coder)(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$)"),
                re!(r"\bsans (?:rien (?:lancer|executer|modifier|deleguer|changer|demarrer|implementer|coder|faire)|(?:le |la |les )?(?:lancer|executer|demarrer|deleguer|implementer|coder|(?:modifier|changer|toucher) (?:le|au) code)(?: (?:encore|maintenant|avant|tant|pour l'instant|pour le moment)\b|$))"),
                re!(r"^(?:brouillon seulement|pas (?:de |d')?(?:lancement|implementation|correction)|pas encore(?: de (?:lancement|correction))?|pas maintenant)(?: (?:pour l'instant|pour le moment)\b|$)"),
                re!(r"^(?:(?:fais|prepare|ecris|redige|propose|donne|cree)(?:-moi)? )?(?:seulement|juste) un (?:plan|brouillon|ticket)\b"),
                re!(r"^(?:do not|don't|never) (?:run|start|launch|delegate|implement|execute|resume|publish)(?: (?:anything|it|this|that|them|these|those|any(?: \w+)?|the (?:jobs?|tasks?|tickets?|agents?|work)))?(?: (?:yet|now|for now|until|before|without)\b|$)"),
                re!(r"^(?:do not|don't|never) (?:change|edit|fix|touch|modify|do)(?: or \w+)*(?: (?:anything|any files?|the (?:code|files)))?(?: (?:yet|now|for now|until|before|without)\b|$)"),
                re!(r"^(?:draft only|not yet|not now)(?: for now\b|$)"),
                re!(r"^(?:just|only) (?:explain|plan|draft)\b"),
                re!(r"\bwithout (?:starting|running|making changes|changing anything)(?: (?:yet|now)\b|$)"),
            ]
            .iter()
            .any(|rule| rule.is_match(clause))
        })
}
fn veto(text: &str) -> bool {
    if let Some(head)=re!(r"^(?:oui|yes|ok|d'accord|i approve|je valide|j'approuve|je confirme|approve|confirmed|confirm for|i confirm for|supprime le compte|delete account|remove account)\b").find(text){
        if !re!(r"^[, ]+(?:lance|start|reprends|run|corrige|fix|do it|fais-le)\b").is_match(&text[head.end()..]){return true}
    }
    text.trim().is_empty()
        || refusal(text)
        ||re!(r"^(?:comment |pourquoi |quels? |quelles? |ou |explique|montre[- ]moi|liste |what |where |why |how |explain |show me |no(?:n)?[,. ]|/|>|```)").is_match(text)
        ||re!(r"^(?:non|no|stop|annule|annuler|cancel|pause|confie\s*:|express\s*:|delegue\s*:)[!. ]*$").is_match(text)
        ||re!(r"^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)|i(?:'ve| have)? (?:reviewed|checked|inspected)|merci|thanks?|thank you|looks good|ca marche)\b").is_match(text)
}
fn permission(text: &str) -> (V, V, bool) {
    let text = re!(r"^(oui|yes|ok), +").replace(text, "$1 ");
    let mut agree = text.trim_end_matches(['.', '!', ' ']);
    if let Some(m) = re!(r"^(?:oui|yes|ok)[, ]+").find(agree) {
        let after = &agree[m.end()..];
        if re!(r"^(?:je valide|j'approuve|i approve|approve|publie|publish|valide)").is_match(after)
        {
            agree = after
        }
    }
    let reviewed=re!(r"^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)(?: (?:le diff|les fichiers|les changements|la modification))?,? (?:et )?je (?:valide|confirme)|i(?:'ve| have)? (?:reviewed|checked|inspected)(?: (?:the )?(?:diff|files|changes|everything|it))?,? (?:and )?(?:i )?approve)$").is_match(agree);
    let approval=re!(r"^(?:oui|ok|d'accord|je valide|valide|j'approuve|approuve|yes|i approve|approve|approved|go ahead|confirme|je confirme|confirm|confirmed)(?: (?:le|la|ce|cette|pour le|pour la|the|this|for the) (plan|livraison|commit|delivery|lancement|start))?$").captures(agree);
    let target = match approval.as_ref().and_then(|a| a.get(1)).map(|m| m.as_str()) {
        Some("plan") => json!("plan"),
        Some("lancement" | "start") => json!("start"),
        Some(_) => json!("delivery"),
        _ => V::Null,
    };
    let decision = if approval.is_some() || reviewed {
        json!("approve")
    } else if re!(r"^(?:publie|publish)(?: la (?:pr|mr)| the (?:pr|mr))?$").is_match(agree) {
        json!("publish")
    } else {
        V::Null
    };
    (decision, target, reviewed)
}
fn fold(text: &str) -> String {
    let folded = text
        .trim()
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase()
        .replace('’', "'");
    re!(r"\s+").replace_all(&folded, " ").into_owned()
}
/// The very words Relais asks for after a full review. "I checked and
/// approve" may answer something else the reply asked to check.
pub(crate) fn full_review(text: &str) -> bool {
    re!(r"^(?:j'ai (?:tout )?relu(?: (?:le diff|les fichiers|les changements|la modification))?,? (?:et )?je valide|i(?:'ve| have)? reviewed(?: (?:the )?(?:diff|files|changes|everything|it))?,? (?:and )?(?:i )?approve)[.! ]*$").is_match(&fold(text))
}
pub(crate) fn flags(text: &str) -> V {
    let text = text.trim();
    let norm = fold(text);
    let (decision, target, reviewed) = permission(&norm);
    let mut request = norm.clone();
    for rule in [
        re!(
            r"\b(?:sans (?:modifier|changer|toucher)|ne (?:modifie|change|touche) pas|ne pas (?:modifier|changer|toucher)) (?:aux |a |les |des |mes )*(?:fichiers? de )?(?:tests?|specs?)\b"
        ),
        re!(
            r"\b(?:without (?:editing|changing|modifying)|(?:do not|don't) (?:change|edit|modify|touch)) (?:the |our |existing )*(?:tests?|specs?)\b"
        ),
        // "Keep the tests green" asks for new ones as the work needs them.
        re!(
            r"\b(?:keep|leave) (?:the |our |existing )*(?:tests?|specs?) (?:files? )?(?:exactly )?(?:unchanged|untouched|intact|alone|frozen|read[- ]only|as (?:is|it is|they are))\b"
        ),
        re!(r"\b(?:tests?|specs?) (?:en lecture seule|inchanges?|read[- ]only|unchanged)\b"),
        re!(
            r"\b(?:tests?|specs?)\b(?: existants?| unitaires?| actuels?| en place)?[, ]+(?:sans (?:les |y )?(?:modifier|changer|toucher)|without (?:editing|changing|modifying) them)\b"
        ),
    ] {
        request = rule.replace_all(&request, " ").into_owned()
    }
    let mut refs = vec![];
    for m in re!(r"(?i)\bR-[0-9A-F]{10}\b").find_iter(text) {
        let id = m.as_str().to_ascii_uppercase();
        if !refs.contains(&id) {
            refs.push(id)
        }
        if refs.len() >= 12 {
            break;
        }
    }
    let correction = re!(r"^(?:no|non)[,. ]+").replace(&norm, "");
    let correct=correction!=norm&&re!(r"^(?:corrige|garde|ajoute|retire|modifie|change|replace|keep|fix|add|remove|please|mets?|il faut)\b").is_match(&correction)&&!veto(&correction);
    let agree = norm.trim_end_matches(['.', '!', ' ']);
    let folder = re!(r"^(?:je confirme ce dossier|(?:i )?confirm this folder)$").is_match(agree);
    let profile = re!(r"^(?:je confirme ce profil|(?:i )?confirm this profile)$").is_match(agree);
    let blocked = veto(&request);
    let stop=re!(r"^(?:(?:please|stp|tu peux|can you|peux-tu|ok)\s+)?(?:stop|pause|suspend|suspends|arrete|arreter|interromps|mets?(?:-le)? en pause|halt|interrupt)\b").is_match(&request);
    let start = !blocked
        && decision.is_null()
        && !folder
        && !profile
        && !re!("^[1-4]$").is_match(text)
        && !stop;
    let resume=start&&re!(r"\b(?:lance|lancer|demarre|demarrer|reprends|reprendre|relance|relancer|poursuis|continue|execute|executer|confie|delegue|vas-y|mets?(?:-le)? en route|implemente|fais-le|occupe-toi|go ahead with|start|run|resume|restart|try again|launch|pick up|implement|go for it|do it|work on|proceed)\b").is_match(&request);
    let stop=stop&&!re!(r"\b(?:ne |n')?(?:stop|arrete|interromps|suspends)\w* pas\b|\b(?:don't|do not|never) (?:stop|pause)|^(?:why|how|comment|pourquoi)\b").is_match(&request);
    let access=re!(r"(?i)^(?:(?:je confirme pour|(?:i )?confirm for)|(?:supprime le compte|(?:delete|remove) account))\s+\S+$").is_match(text).then(||key_for(&re!(r"\s+").replace_all(&text.to_lowercase()," ")));
    let open=re!(r"^(?:(?:peux-tu|tu peux|stp|can you|could you|please) )?(?:ouvre|rouvre|montre[- ]moi|affiche|reviens sur|donne[- ]moi acces|open|reopen|show(?: me)?|go to|attach to)\b").is_match(&norm)&&
        !re!(r"\b(?:pas|sans|ne|don't|do not|never|not)\b").is_match(&norm);
    let terminal = open
        && re!(r"\b(?:terminal|session|agent|tmux|jaunt|worker|implementeur)\b").is_match(&norm);
    let questions = open && re!(r"\bquestions?\b").is_match(&norm);
    json!({"decision":decision,"confirmFolder":folder,"confirmProfile":profile,"reviewed":reviewed,
        "canCorrect":correct,"approvalFor":target,"refs":refs,"keepTests":request!=norm,
        "canAnswer":!folder&&!profile&&(!blocked||decision=="approve"&&!reviewed),
        "canStart":start&&!open,"resume":resume&&!open,"stop":stop,"openTerminal":terminal,"openQuestions":questions,
        "addressed":addressed_reply(text),"accessHash":access,"delegate":dispatch_order(text),
        "hash":key_for(text)
    }).compact()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_words_of_a_full_review_integrate_at_once() {
        for text in [
            "J’ai relu et je valide",
            "j'ai tout relu, je valide.",
            "I reviewed and approve.",
            "I have reviewed the diff and I approve!",
        ] {
            assert!(full_review(text), "{text}");
            assert_eq!(flags(text)["reviewed"], true, "{text}");
        }
        for text in [
            "yes",
            "J’ai vérifié, je confirme",
            "I checked and approve",
            "I reviewed and approve, then rename the file",
            "Write “I reviewed and approve” in the guide",
        ] {
            assert!(!full_review(text), "{text}")
        }
    }
    #[test]
    fn orders() {
        for msg in [
            "ne confie rien",
            "Express est utile",
            "confie-moi la suite",
            "Comment déléguer en express ?",
            "express : ",
            "# exemple\nconfie : ceci",
        ] {
            assert!(!dispatch_order(msg))
        }
        for msg in [
            "délègue : corrige",
            "CONFIE: adapte",
            "  express :\n  traite",
        ] {
            assert!(dispatch_order(msg))
        }
    }
    #[test]
    fn a_constraint_is_no_refusal() {
        for msg in [
            "Corrige le bug du panier, ne touche pas au CSS.",
            "Corrige, mais ne change rien d'autre.",
            "Corrige le calcul sans modifier l'API publique.",
            "Ajoute un mode lecture seule au tableau.",
            "Le bouton n'est pas encore aligné, corrige-le.",
            "Le bouton ne relance pas la lecture, corrige ça.",
            "Fix the header. Do not change the API.",
            "Named lines do not change. Rebuild the pages.",
            "Make the field read-only for guests.",
            "The job is not yet documented: write it.",
            "Build the page. Never start the server in tests.",
            "Read the count again in the chain, read-only, before applying the change.",
            "Ne modifie aucun test de paiement, corrige le calcul.",
            "Installe la mise à jour, me fais pas attendre.",
        ] {
            assert!(flags(msg).b("canStart"), "{msg}");
        }
        for msg in [
            "Regarde ce bug mais ne touche à rien.",
            "Analyse le module, ne modifie rien.",
            "Écris le ticket sans le lancer.",
            "Prépare le ticket, pas encore de lancement.",
            "Crée un brouillon, ne lance pas le ticket.",
            "Ne lance rien pour ces tests.",
            "Prepare the next ones, do not start them.",
            "Look at it but don't change anything.",
            "Prepare the fix. Not yet, I will tell you.",
            "Read-only: check the config.",
            "Do not edit any files.",
            "Do not edit or commit anything.",
            "Résume ce module, ne modifie aucun fichier et n'écris rien.",
            "Propose trois idées sans modifier le code.",
            "Vérifie la config, en lecture seule.",
        ] {
            assert!(!flags(msg).b("canStart"), "{msg}");
        }
    }
    #[test]
    fn grants() {
        assert_eq!(flags("oui, je valide le plan.")["approvalFor"], "plan");
        for msg in [
            "oui si ça marche",
            "I approve but change the title",
            "> je valide",
            "Do not run",
            "Ne lance surtout pas ça",
            "Liste les tâches",
            "show me the terminal",
        ] {
            let turn = flags(msg);
            assert!(!turn.b("canStart") && turn["decision"].is_null(), "{msg}");
        }
        let turn = flags("Réponds 3 à la question sur les coûts.");
        assert_eq!(
            turn["addressed"],
            json!({"subject":subject_key("Coûts"),"index":2})
        );
        for msg in [
            "Corrige sans toucher aux tests",
            "Fix it. Leave the existing tests as they are.",
            "Fix it and keep our tests unchanged",
        ] {
            let turn = flags(msg);
            assert!(turn.b("keepTests") && turn.b("canStart"), "{msg}");
        }
        for msg in [
            "Build the route. Keep the existing test suite green.",
            "Ajoute la route, ne casse pas les tests existants.",
        ] {
            let turn = flags(msg);
            assert!(!turn.b("keepTests") && turn.b("canStart"), "{msg}");
        }
        assert!(flags("Start the task without modifying tests").b("resume"));
        assert!(flags("Ouvre la session de l’agent").b("openTerminal"));
        assert!(!flags("N’ouvre pas la session de l’agent").b("openTerminal"));
        assert!(!flags("Why did you open the terminal?").b("openTerminal"));
        assert!(flags("Rouvre les questions").b("openQuestions"));
    }
}
