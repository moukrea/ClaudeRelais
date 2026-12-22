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
/// A line some program wrote: a log, a stack, the top of a generated file.
fn printed(line: &str) -> bool {
    re!(r#"^(?:\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d|\[?\d\d:\d\d:\d\d|\[?(?:TRACE|DEBUG|INFO|NOTICE|WARN|WARNING|ERROR|FATAL|CRITICAL)\b[\]:]|\w+Warning: |[\w.]*(?:Error|Exception)(?: \[\w+\])?: |(?:error|fatal|panic)(?:\[\w+\])?: |npm (?:ERR!|error|WARN|warn) |at \S+(?: \(|:\d)|File ".*", line \d|Traceback \(|\$ \S|//|<!--|/\*|\*/|(?:#|;|--|%).*\b(?i:do not (?:edit|modify|change|touch)))"#).is_match(line)
}
/// What the person typed themselves, folded on one line. Code, quotes and what
/// a program printed order nothing and refuse nothing.
fn own_words(text: &str) -> String {
    let text = re!(r"(?s)```.*?```").replace_all(text, "\n");
    let text = re!(r"(?ms)^[ \t]*/\*.*?\*/").replace_all(&text, "\n");
    let mut out = String::new();
    let mut gap = false;
    for line in text.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('>') || line.starts_with("```") || printed(line) {
            gap = true;
            continue;
        }
        let line = re!(r#"`[^`]*`|"[^"]*"|“[^”]*”|«[^»]*»"#).replace_all(line, "x");
        let item = re!(r"^(?:[-*•+]|\d{1,3}[.)])\s+").replace(&line, "");
        // A line that goes on with the previous one is the same sentence.
        let fresh = gap || item.len() < line.len() || item.starts_with(char::is_uppercase);
        if !out.is_empty() {
            let open = !out.ends_with(['.', '!', '?', ':', ';', ',']);
            out.push_str(if fresh && open { ". " } else { " " })
        }
        out.push_str(&item);
        gap = false;
    }
    let out = fold(&out);
    // A generated file asks not to be edited by hand: this refuses no request.
    let out = re!(r"(generated\b(?:[^.!?;]|\.\w){0,160}[.,;:!) -]*)(?:please )?(?:do not|don't) (?:edit|modify|change|touch)(?: (?:this file|it|by hand|manually|directly))*(\s*(?:[.,;:!?)]|$))").replace_all(&out, "$1$2");
    re!(r"(\bgenere\w*\b(?:[^.!?;]|\.\w){0,160}[.,;:!) -]*)ne (?:pas )?(?:modifie|edite|change|touche)(?:r|z)?(?: pas)?(?: (?:ce fichier|a la main|manuellement|directement))*(\s*(?:[.,;:!?)]|$))").replace_all(&out, "$1$2").into_owned()
}
/// The clauses an order not to do something can stand in.
fn clauses(text: &str) -> impl Iterator<Item = &str> {
    re!(r"[.,;:!?()>*]+|\b(?:et|mais|puis|alors|stp|and|but|so|then|please)\b")
        .split(text)
        .map(|clause| clause.trim_matches([' ', '-']))
}
/// An order not to start, in one clause of the message. What the work must
/// leave alone ("do not change the API", "a read-only field", "the button is
/// not yet aligned") is part of the request, and refuses nothing.
fn refusal(text: &str) -> bool {
    // "Read-only" speaks of the whole message at one of its ends, of a field elsewhere.
    re!(r"^(?:(?:stay|reste) )?(?:en )?(?:read[- ]only|lecture seule) ?[.,;:]|(?:^|[.,;:(] ?)(?:(?:stay|reste) )?(?:en )?(?:read[- ]only|lecture seule)[.!) ]*$").is_match(text)
        || clauses(text).any(|clause| {
            [
                re!(r"^(?:surtout )?(?:ne |n')?(?:lance|confie|delegue|execute|demarre|implemente|code|reprends|relance|publie)\w* (?:surtout |absolument )?(?:rien|aucun|pas(?: (?:ca|cela|(?:le |ce |de )?ticket|la tache|l'agent|d'agent|le travail))?(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$))"),
                re!(r"^(?:surtout )?(?:ne |n')?(?:modifie|fais|change|touche|corrige)\w* (?:surtout |absolument )?(?:a )?(?:rien|pas|aucun fichier)(?: (?:ca|cela|le code|(?:les? |aux? |de )?fichiers?|le depot|de correction))?(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$)"),
                re!(r"^(?:surtout |merci de )?ne (?:pas|rien) (?:lancer|modifier|deleguer|executer|faire|changer|demarrer|implementer|coder)(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$)"),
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
/// They want the change in their own files, without a commit. A ticket always
/// ends with one.
fn uncommitted(text: &str) -> bool {
    clauses(text).any(|clause| {
        [
            re!(r"^(?:do not|don't|never) (?:make (?:a|any) )?commits?(?: (?:or|nor) push)?(?: (?:anything|it|this|that|them|these|(?:the|my|your|any) changes?|yet|now|for now|for me))*(?: (?:until|before|unless|without)\b.*)?$"),
            re!(r"\bwithout (?:a |any )?commit(?:s|ting)?(?: (?:anything|it|this|that|them|(?:the|my|any) changes?))?$"),
            re!(r"^no commits?(?: (?:yet|for now|now))?$"),
            re!(r"^(?:leave|keep) (?:it |them |this |that |everything |(?:the|my|your) (?:changes?|files?|work) )?uncommitted\b"),
            re!(r"^(?:i'll|i will) (?:do the )?commit\b"),
            re!(r"^(?:surtout )?(?:ne |n')?commit(?:e|es|ez|te|tes|tez|ter|er)? (?:surtout )?(?:pas|rien)(?: (?:ca|encore|maintenant|tout de suite|pour l'instant|pour le moment))*(?: (?:avant|tant|sans)\b.*)?$"),
            re!(r"^(?:surtout )?ne (?:pas|rien) commit\w*(?: (?:encore|maintenant|pour l'instant|pour le moment))?$"),
            re!(r"^(?:surtout )?(?:ne |n')?(?:fais|cree)\w* (?:pas|aucun) (?:de |d')?commits?\b"),
            re!(r"\bsans (?:faire de |aucun |rien |le |les )?commit\w*$|^pas de commits?\b"),
            re!(r"^je (?:m'occupe du commit|(?:le |les )?commit\w* moi-meme)\b"),
        ]
        .iter()
        .any(|rule| rule.is_match(clause))
    })
}
/// The sentences of a folded message, each with whether it asks something.
fn sentences(text: &str) -> Vec<(&str, bool)> {
    let mut all = vec![];
    let mut from = 0;
    let ends = re!(r"[.!?;…]+(?:[\s)]+|$)")
        .find_iter(text)
        .map(|m| (m.start(), m.end()))
        .chain([(text.len(), text.len())]);
    for (stop, next) in ends {
        let part = text[from..stop].trim_matches([' ', '-', '(', ')', ',']);
        if !part.is_empty() {
            let tag = re!(r", ?(?:ok|please|stp|svp|d'accord|right)$").is_match(part);
            all.push((part, text[stop..next].contains('?') && !tag))
        }
        from = next
    }
    all
}
fn asking(s: &str) -> bool {
    re!(r"^(?:please )?(?:(?:comment|pourquoi|quels?|quelles?|ou|liste|what|where|why|how|explain|show me)(?: |$)|explique|montre[- ]moi)").is_match(s)
}
/// Thanks or a remark on the work: it asks for nothing by itself.
fn courteous(s: &str) -> bool {
    re!(r"^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)|i(?:'ve| have)? (?:reviewed|checked|inspected)|merci|thanks?|thank you|looks good|ca marche)\b").is_match(s)
}
/// A command that reads, runs or tells, and leaves the files as they are.
fn reads(s: &str) -> bool {
    re!(r"^(?:(?:and|then|now|please|also|just|can you|could you|peux-tu|tu peux|stp|maintenant|puis|juste)[ ,]+)*(?:run|rerun|review|check|verify|test|look|read|find|search|list|tell|give|describe|summari[sz]e|compare|analy[sz]e|investigate|explore|count|measure|profile|audit|inspect|scan|think|suggest|commit|push|resume|relis|relire|lis|lire|dis|decris|donne|(?:regarde|verifie|teste|cherche|trouve|resume|analyse|examine|inspecte|compte|mesure|etudie|propose|rejoue)[rz]?|(?:lance|execute|relance)[rz]? (?:les?|la) (?:tests?|suite|controles?|specs?)|fais tourner)\b").is_match(s)
}
/// Whether what follows "stop" or "show" is the work of Relais, or nothing.
/// Anything else is a wish for the product.
fn relais_work(rest: &str, stop: bool) -> bool {
    let rest = rest.split([',', ':', '(']).next().unwrap_or_default();
    let rest = rest.trim_matches([' ', '-']);
    let rest = re!(r"^(?:(?:les?|la|ce|cet|cette|ces|mon|ma|mes|tous|toutes|the|this|that|these|those|my|your|all|any|every|full|whole|last|latest|current|pending|other|first|second|next|previous|running|active|derni(?:er|ere)s?|autres?|prochaine?) |l')+").replace(rest, "");
    let bare = re!(
        r"^(?:(?:it|that|this|them|everything|all|ones?|there|here|now|please|again|for now|for today|right now|right away|immediately|ca|cela|tout|les?|la|toi|stp|svp|maintenant|encore|tout de suite|pour l'instant|pour le moment|pour aujourd'hui)(?: |$))*$"
    );
    // The noun ends there: "the ticket of the cart", not "the ticket count".
    let named = re!(
        r"^(?:(?:une? |an? )?(?:terminal|session)(?:$| (?:for|on|to|pour|sur)\b)|(?:r-[0-9a-f]{10}|tickets?|jobs?|terminals?|terminaux|tmux|jaunt|agents?|workers?|implementeurs?|dashboard|tableau de bord|inbox)(?:$| (?:of|for|on|about|in|with|and|again|now|please|that|which|who|is|you|we|i|called|named|working|running|r-|instead|right|here|to|before|after|until|de|du|des|d'|pour|sur|dans|en|au|aux|qui|que|dont|et|encore|maintenant|stp|svp|avant|apres|jusqu'a|actuel|actuelle)\b))"
    );
    let shown = re!(
        r"^(?:work|travail|travaux|tasks?|taches?|sessions?|questions?|decisions?|choices|choix|livraisons?|delivery|deliveries|diffs?|commits?|changes|changements?|modifications?|reviews?|revue|relecture|drafts?|brouillons?|plan|pr|mr)(?:$| (?:of|again|now|please|you|we|i|r-|and|here|in full|before|de|du|des|d'|et|stp|svp|encore|maintenant|avant|en entier|ici)\b)"
    );
    let halted = re!(
        r"^(?:(?:work|travail|travaux|tasks?|taches?)(?:$| (?:on|in|for|under|en|sur|pour|dans)\b)|(?:de )?(?:travailler|coder|working|coding)\b)"
    );
    bare.is_match(&rest)
        || named.is_match(&rest)
        || shown.is_match(&rest)
        || stop && halted.is_match(&rest)
}
fn stops(s: &str) -> bool {
    re!(r"^(?:(?:please|stp|tu peux|can you|peux-tu|ok)\s+)?(?:stop|pause|suspends?|arrete|arreter|interromps|mets?(?:-le)? en pause|halt|interrupt)\b")
        .find(s)
        .is_some_and(|m| relais_work(&s[m.end()..], true))
}
fn opens(s: &str) -> bool {
    re!(r"^(?:(?:peux-tu|tu peux|stp|can you|could you|please) )?(?:ouvre|rouvre|montre(?:[- ]moi)?|affiche|reviens sur|donne[- ]moi acces(?: aux?)?|open|reopen|show(?: me)?|go to|attach to)\b")
        .find(s)
        .is_some_and(|m| relais_work(&s[m.end()..], false))
}
/// How far the words that only make a request polite go.
fn polite(s: &str) -> usize {
    re!(r"^(?:(?:can|could|would|will) you|you (?:can|could|should|must|may)|i(?:'d| would) like you to|i (?:want|need) you to|let's|make sure to|don't forget to|remember to|go ahead and|peux-tu|tu peux|pourrais-tu|tu pourrais|tu dois|je veux que tu|j'aimerais que tu|il (?:faut|faudrait)(?: que tu)?|faut|on va|merci (?:de|d')|pense a|n'oublie pas (?:de|d'))(?: (?:also|now|please|just|then|instead|aussi|maintenant|juste|ensuite|plutot|stp))* ?").find(s).map_or(0, |m| m.end())
}
/// Whether a clause orders a change or a start. A question only does so when
/// it is a request put politely.
fn order(clause: &str, asks: bool) -> bool {
    let clause = clause.trim_matches([' ', '-']);
    let clause = re!(r"^(?:(?:and|also|then|now|so|next|please|but|first|finally|instead|rather|just|well|et|aussi|puis|ensuite|maintenant|alors|donc|du coup|stp|svp|s'il te plait|mais|d'abord|enfin|plutot|juste)\b[ ,-]*)+").replace(clause, "");
    let polite = polite(&clause);
    if asks && polite == 0 {
        return false;
    }
    let body = &clause[polite..];
    let action = re!(r"(?x)^(?:
        (?:fix|repair|correct|patch|solve|resolve|address|handle|add|append|insert|remove|delete|drop|strip|trim
        |change|modify|edit|update|upgrade|bump|rename|replace|swap|move|put|place|set|reset|make|create|write
        |build|rebuild|generate|regenerate|implement|refactor|rewrite|restructure|reorgani[sz]e|clean|simplify
        |use|turn|switch|convert|migrate|port|install|configure|wire|hook|connect|enable|disable|allow|permit
        |refuse|reject|forbid|block|accept|support|keep|restore|revert|undo|redo|apply|adjust|adapt|align|center
        |centre|extend|expand|reduce|increase|limit|cap|round|split|separate|merge|combine|extract|inline|hide
        |show|display|print|render|format|sort|filter|group|highlight|translate|document|finish|complete|include
        |exclude|improve|optimi[sz]e|speed|return|throw|raise|store|save|cache|log|expose|export|import|introduce
        |ensure|prevent|avoid|treat|mark|tag|stop|pause|cover|validate|escape|sanitize|encode|parse|debounce
        |throttle|retry|wrap|name|call|define|declare|comment|mention|open|start|launch|get\ rid|try\ again|work\ on|pick\ up
        |(?:run|resume|do)\ (?:it|this|that|them|both|all|the\ same|option)|(?:the\ )?same\ (?:for|in|with|thing))
        |(?:corrige|repare|regle|ajoute|insere|retire|enleve|supprime|efface|change|modifie|remplace|renomme
        |deplace|cree|genere|regenere|implemente|code|refactorise|nettoie|simplifie|utilise|passe|migre|installe
        |configure|branche|connecte|active|desactive|autorise|refuse|rejette|accepte|gere|garde|conserve|restaure
        |applique|ajuste|adapte|aligne|centre|augmente|limite|separe|decoupe|fusionne|regroupe|cache|masque
        |affiche|montre|trie|filtre|documente|termine|complete|ameliore|optimise|retourne|enregistre|stocke
        |exporte|importe|nomme|appelle|declare|commente|precise|indique|empeche|evite|bloque|traite|marque|lance|relance|demarre|arrete)[rsz]?
        |mets?|mettre|remets?|remettre|fais|faire|refais|refaire|ecris|ecrire|reecris|construis|construire
        |convertis|convertir|interdis|etends|etendre|reduis|reduire|arrondis|arrondir|extrais|extraire|traduis
        |traduire|finis|finir|inclus|inclure|exclus|exclure|renvoie|renvoyer|rends|rendre|reprends
        |reprendre|prevois|occupe-toi|annule\ (?:les?|la|l'|ce|cette)|idem|pareil\ (?:pour|dans)
        |(?:la\ )?meme\ chose
        )\b").is_match(body);
    let told = re!(
        r"^(?:keep (?:me|up|in mind|going)|show me|montre[- ]moi|make sense|(?:make|write|create|fais|ecris)(?:[- ]moi)? (?:an?|une?|the|le|la) (?:plan|list|summary|liste|resume|point|synthese|revue)|(?:re)?lancer? (?:les?|la) (?:tests?|suite|controles?|specs?))\b"
    );
    // "Format is wrong" tells, "format the total" orders.
    let tells = re!(
        r"^\S+ (?:is|are|was|were|has|had|does|doesn't|isn't|aren't|should|must|will|est|sont|n'est|ne|doit)\b"
    );
    action && !told.is_match(body) && !tells.is_match(body) && !stops(body) && !opens(body)
}
/// Whether a sentence orders something, past the thanks, the yes or the no it
/// may open with.
fn orders(s: &str, asks: bool) -> bool {
    let shown = opens(s);
    if asking(s) && !shown {
        return false;
    }
    let asks = asks && polite(s) == 0;
    // "Merci de corriger" is itself the request.
    let lead = re!(r"^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)|i(?:'ve| have)? (?:reviewed|checked|inspected)|merci(?: beaucoup| bien)?|thanks?(?: a lot| again)?|thank you|looks good|ca marche|oui|yes|ok|okay|d'accord|non?|perfect|parfait|great|super|nice|good|cool|bien|i approve|je valide|j'approuve)\b")
        .find(s)
        .filter(|_| !re!(r"^merci d(?:e |')").is_match(s));
    let body = &s[lead.map_or(0, |m| m.end())..];
    if lead.is_some() || shown || reads(s) {
        re!(r"[,:(]|\b(?:and|et|then|puis|but|mais|so|donc)\b")
            .split(body)
            .any(|clause| order(clause, asks))
    } else {
        re!(r"[,:(] ").split(body).any(|clause| order(clause, asks))
    }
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
/// The message without what it says of the tests to leave alone: that asks for
/// a protection, and refuses nothing.
fn free_of_tests(text: &str) -> String {
    let mut request = text.to_owned();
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
    request
}
/// An approval Relais already accepts, then something more to do. Whatever may
/// bear on what is approved, "it" to begin with, makes it a correction instead.
fn approved_and_more(text: &str) -> V {
    let mut found = V::Null;
    for m in re!(r"[,.;:!]+|\s(?:and|et|also|then|now|aussi|puis|maintenant|ensuite|but|mais)\b")
        .find_iter(text)
        .take(6)
    {
        let (decision, target, reviewed) = permission(&text[..m.start()]);
        if decision.is_null() {
            continue;
        }
        let rest = text[m.start()..].trim_start_matches([',', '.', ';', ':', '!', ' ']);
        let more = sentences(rest);
        let Some((next, asks)) = more.first() else {
            continue;
        };
        let added = re!(r"^(?:and|et|also|aussi|now|maintenant|next|then|puis|ensuite|after that|apres ca|en plus|par ailleurs)\b|\b(?:too|as well|also|aussi|egalement|en plus)\b").is_match(next);
        let bound = refusal(rest)
            || re!(r"\b(?:but|except|unless|wait|hold|instead|rather|however|(?:and|but|et) first|before|until|once|only if|provided|don't|do not|never|make sure|ensure|check|verify|mais|sauf|attends|attendez|plutot|cependant|toutefois|d'abord|avant|jusqu'a|tant que|une fois|a condition|ne|assure-toi|verifie)\b|\bn'|\bfirst(?: ?[.,;!]|$)|\b(?:it|its|this|that|these|them|those)\b|-(?:le|la|les)\b|\b(?:and|et|then|puis|now|maintenant|also|aussi) (?:merge|integrate|commit|push|publish|deploy|land|integre|fusionne|pousse|publie|deploie)\b").is_match(rest);
        found = if added && !bound && orders(next, *asks) {
            json!({"decision":decision,"approvalFor":target,"reviewed":reviewed}).compact()
        } else {
            V::Null
        }
    }
    found
}
/// "Thanks, go ahead" agrees as "go ahead" does.
fn past_thanks(text: &str) -> std::borrow::Cow<'_, str> {
    re!(r"^(?:(?:merci(?: beaucoup)?|thanks?(?: a lot)?|thank you|looks good|lgtm|perfect|parfait|great|super|nice|good|cool)[,.!; ]+)+").replace(text, "")
}
/// "Yes, do it" says no more than yes.
fn merely(text: &str) -> bool {
    re!(r"(?x)^(?:(?:oui|yes|ok|d'accord|please|stp|go\ ahead|go\ on|go\ for\ it|vas-y|allez-y|proceed|continue|poursuis
        |(?:do|implement|start|run|merge|integrate|ship|land|commit|push|publish|deploy|release|send|keep|accept
          |finish|complete|finali[sz]e|apply|use|include|take|save|validate)(?:\ (?:it|this|that))?(?:\ (?:as\ is|like\ that))?
        |(?:fais|implemente|lance|integre|fusionne|pousse|publie|livre|envoie|garde|laisse|accepte|termine|finis|applique
          |prends|valide)(?:-(?:le|la|les))?(?:\ (?:ca|cela|comme\ ca|tel\ quel))?)(?:[,.!;\ ]+|$))+$").is_match(&past_thanks(text))
}
/// A yes, a no or thanks: what it sets off depends on what it answers, which
/// `place` knows.
fn assent(parts: &[(&str, bool)], own: bool, text: &str, turn: &V) -> V {
    let first = parts.first().map_or("", |p| p.0);
    let yes = re!(r"^(?:oui|yes|ok|d'accord|i approve|je valide|j'approuve)\b").is_match(first);
    let no = re!(r"^non?(?:[, ]|$)").is_match(first);
    let mere = merely(text);
    let order = (yes || no) && own && !mere;
    let body = past_thanks(text);
    let agree = !order
        && turn["decision"] != "publish"
        && turn["approvalFor"] != "delivery"
        && !turn.b("reviewed")
        && !parts.iter().any(|(_, asks)| *asks)
        && (mere || turn["decision"] == "approve" || re!(r"^(?:(?:oui|yes|ok|d'accord|go ahead|go on|vas-y|allez-y|do it|fais-le|proceed|continue|poursuis)\b|[1-4]$)").is_match(&body))
        && !re!(r"\b(?:but|mais|except|sauf|unless|if|si|wait|attends|attendez|hold|later|plus tard|not|don't|never|no|non|pas|ne|jamais|thanks?|merci|d'abord|before|avant|instead|plutot|nothing|rien)\b").is_match(&body);
    // "Yes but the title is wrong" says what to correct.
    let but = yes && re!(r"[,.;! ](?:but|mais) \S").is_match(text);
    let remark = !order
        && !mere
        && (yes || no || courteous(first))
        && (but || parts.iter().any(|p| faulty(p.0)))
        && !parts.iter().any(|p| p.1)
        && !re!(r"\b(?:wait|hold on|attends|attendez|later|plus tard|not now|pas maintenant|plutot (?:pas|non)|rather not)\b").is_match(text);
    if order || agree || remark {
        json!({"order":order||mere&&own,"mere":mere,"agree":agree,"remark":remark})
    } else {
        V::Null
    }
}
/// Whether a sentence says that something is not as it should be.
fn faulty(s: &str) -> bool {
    re!(r"\b(?:must|needs?|has to|have to|wrong|missing|broken|incorrect|instead|i'd rather|(?:i want|i meant|i'd like) (?:the|an?|it|you|to|more|less)|il faut|il faudrait|faux|fausse|manque|plutot|a la place|prefere?|je (?:veux|voudrais) (?:les?|la|une?|que|plus|moins))\b").is_match(s)
        // "That should do" finds no fault.
        || re!(r"\b(?:should|too|doit|doivent|devrait|devraient|trop) \w").is_match(s)
            && !re!(r"\b(?:should|devrait|devraient|doit) (?:do|work|be (?:fine|good|ok|okay|enough)|aller|marcher|suffire|convenir|etre (?:bon|bien))\b").is_match(s)
}
/// What `flags` leaves open, once it is known which decision the message
/// answers and whether the last reply proposed something. A yes only settles
/// the decision on the table: without one, it accepts the proposal.
pub(crate) fn place(turn: &mut V, pending: &str, approves: bool, offered: bool) {
    let (assent, more) = (turn["assent"].take(), turn["more"].take());
    turn.without(&["assent", "more"]);
    let order = assent.b("order");
    let fixes = order && !assent.b("mere") || assent.b("remark");
    match pending {
        "" if order || assent.b("agree") && offered => {
            // A plain yes also starts the ticket the last reply looked at.
            turn.merge(json!({"canStart":true,"resume":!order||assent.b("resume"),"agreed":(!order).then_some(true)}))
        }
        "delivery" if approves && more.is_object() => {
            turn.merge(more);
            turn.merge(json!({"canStart":true,"next":true}))
        }
        "delivery" | "human-review" if fixes || more.is_object() => {
            turn.merge(json!({"canCorrect":true,"changes":true}))
        }
        "question" if assent.is_object() => turn["canAnswer"] = json!(true),
        _ => {}
    }
}
pub(crate) fn flags(text: &str) -> V {
    let text = text.trim();
    let norm = fold(text);
    let said = own_words(text);
    let (decision, target, reviewed) = permission(&norm);
    let request = free_of_tests(&said);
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
    let agree = norm.trim_end_matches(['.', '!', ' ']);
    let folder = re!(r"^(?:je confirme ce dossier|(?:i )?confirm this folder)$").is_match(agree);
    let profile = re!(r"^(?:je confirme ce profil|(?:i )?confirm this profile)$").is_match(agree);
    let access=re!(r"(?i)^(?:(?:je confirme pour|(?:i )?confirm for)|(?:supprime le compte|(?:delete|remove) account))\s+\S+$").is_match(text).then(||key_for(&re!(r"\s+").replace_all(&text.to_lowercase()," ")));

    // Each sentence counts: thanks or a question before an order leave it
    // whole. An order not to start wins over all of them.
    let parts = sentences(&request);
    let (first, asks) = parts.first().copied().unwrap_or_default();
    let own = orders(first, asks);
    let later = parts.iter().skip(1).any(|(s, asks)| orders(s, *asks));
    let refused = refusal(&request)
        || re!(r"^/[\w:-]+(?:\s|$)").is_match(text)
        || said.is_empty() && !text.lines().any(|line| printed(line.trim()));
    let yes = re!(r"^(?:oui|yes|ok|d'accord|i approve|je valide|j'approuve|je confirme|approve|confirmed|confirm for|i confirm for|supprime le compte|delete account|remove account)\b").find(first)
        .is_some_and(|head| !re!(r"^[, ]+(?:lance|start|reprends|run|corrige|fix|do it|fais-le)\b").is_match(&first[head.end()..]));
    let no = re!(r"^non?(?:[, ]|$)").is_match(first);
    let closed = re!(r"^(?:stop|annule|annuler|cancel|pause|confie\s*:|express\s*:|delegue\s*:)$")
        .is_match(first);
    let aside = asking(first) || courteous(first) || stops(first) || opens(first);
    let blocked = refused || !later && (yes || no || closed || aside && !own);
    let live = !refused && uncommitted(&request);
    let start = !blocked
        && !live
        && decision.is_null()
        && !folder
        && !profile
        && !re!("^[1-4]$").is_match(text);
    let resume=re!(r"\b(?:lance|lancer|demarre|demarrer|reprends|reprendre|relance|relancer|poursuis|continue|execute|executer|confie|delegue|vas-y|mets?(?:-le)? en route|implemente|fais-le|occupe-toi|go ahead with|start|run|resume|restart|try again|launch|pick up|implement|go for it|do it|work on|proceed)\b").is_match(&request);
    let stop = parts.iter().any(|(s, _)| stops(s))
        && !re!(r"\b(?:ne |n')?(?:stop|arrete|interromps|suspends)\w* pas\b|\b(?:don't|do not|never) (?:stop|pause)|^(?:why|how|comment|pourquoi)\b").is_match(&request);
    let correction = re!(r"^non?[,. ]+").replace(&request, "");
    let correct = no
        && !refused
        && !asking(&correction)
        && (own
            || later
            || re!(r"^(?:corrige|garde|ajoute|retire|modifie|change|replace|keep|fix|add|remove|please|mets?|il faut)\b|\b(?:instead|rather|plutot|a la place)\b").is_match(&correction)
                && !re!(r"\b(?:plutot (?:pas|non)|rather not)\b").is_match(&correction));
    let open=re!(r"^(?:(?:peux-tu|tu peux|stp|can you|could you|please) )?(?:ouvre|rouvre|montre[- ]moi|affiche|reviens sur|donne[- ]moi acces|open|reopen|show(?: me)?|go to|attach to)\b").is_match(&norm)&&
        !re!(r"\b(?:pas|sans|ne|don't|do not|never|not)\b").is_match(&norm);
    let terminal = open
        && re!(r"\b(?:terminal|session|agent|tmux|jaunt|worker|implementeur)\b").is_match(&norm);
    let questions = open && re!(r"\bquestions?\b").is_match(&norm);
    let open_to = !refused && !live && !folder && !profile && access.is_none();
    let approval = json!({"decision":decision,"approvalFor":target,"reviewed":reviewed});
    let mut accord = V::Null;
    if open_to && !start {
        accord = assent(&parts, own, &request, &approval);
        if accord.is_object() {
            accord["resume"] = json!(resume || request.contains("go ahead"))
        }
    }
    // A quote or code before the yes leaves in doubt what it approves.
    let more = if open_to && norm.starts_with(first) {
        approved_and_more(&said)
    } else {
        V::Null
    };
    // Nothing to change: a question, or a command that only reads or runs.
    let answers = decision.is_null()
        && open_to
        && !own
        && !later
        && !parts.iter().any(|(s, _)| stops(s) || opens(s))
        && (parts.iter().any(|(_, asks)| *asks)
            || asking(first)
            || reads(first)
            || re!(r"^(?:est-ce|c'est quoi|qu'est-ce|qui|quand|combien|y a-t-il|is|are|does|do|did|was|were|has|have|which|who|when|can|should|could|would) ").is_match(first));
    let changes =
        !merely(&request) && (correct || own || later || parts.iter().any(|p| faulty(p.0)));
    let delivers = !live
        && re!(r"\b(?:commit|deliver|merge|integrat|ship|push|livr|integr|pouss|fusionn)")
            .is_match(&request);
    json!({"decision":decision,"confirmFolder":folder,"confirmProfile":profile,"reviewed":reviewed,
        "canCorrect":correct,"approvalFor":target,"refs":refs,"keepTests":free_of_tests(&norm)!=norm,
        "canAnswer":!folder&&!profile&&(!blocked||decision=="approve"&&!reviewed),
        "canStart":start,"resume":start&&resume,"stop":stop,"openTerminal":terminal,"openQuestions":questions,
        "addressed":addressed_reply(text),"accessHash":access,"delegate":dispatch_order(text),
        "changes":changes,"asks":answers.then_some(true),"live":live.then_some(true),"delivers":delivers.then_some(true),
        "assent":accord,"more":more,"hash":key_for(text)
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
