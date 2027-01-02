//! Derive a small set of capabilities from the user's latest message.
//! No tool can supply the words that authorize its own side effects.
use crate::common::*;
use std::collections::BTreeSet;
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
    let Some(c)=re!(r"(?i)^(?:réponds?|reponds?|reply|answer)\s+([1-6])\s+(?:à|a|to|for)\s+(?:(?:la question sur|the question about)\s+)?([^?!\r\n]{1,180}?)\.?$").captures(text)else{return V::Null};
    json!({"index":c[1].as_bytes()[0]-b'1',"subject":subject_key(&c[2])})
}
/// A line some program wrote: a log, a stack, the top of a generated file.
fn printed(line: &str) -> bool {
    re!(r#"^(?:\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d|\[?\d\d:\d\d:\d\d|\[?(?:TRACE|DEBUG|INFO|NOTICE|WARN|WARNING|ERROR|FATAL|CRITICAL)\b[\]:]|\w+Warning: |[\w.]*(?:Error|Exception)(?: \[\w+\])?: |(?:error|fatal|panic)(?:\[\w+\])?: |npm (?:ERR!|error|WARN|warn) |at \S+(?: \(|:\d)|File ".*", line \d|Traceback \(|\$ \S|//|<!--|/\*|\*/|(?:#|;|--|%).*\b(?i:do not (?:edit|modify|change|touch)))"#).is_match(line)
}
/// What the person typed themselves, folded on one line. Code, quotes and what
/// a program printed order nothing and refuse nothing.
fn own_words(text: &str) -> String {
    typed_words(text, false)
}
/// The word that stands for a piece of code where a command may be left for
/// after the change: a step of the ticket, one that sends the work somewhere,
/// any other command, or only a name. Nobody types the last three.
fn stand_in(code: &str) -> &'static str {
    let printed = code.starts_with('`');
    let code = code.trim_matches(|c: char| "`\"“”«» $".contains(c));
    // One command alone, that checks or builds in the folder it runs in.
    if re!(r"<[a-z][\w .|-]*>").is_match(code) {
        // "`pay <member> <amount>`" tells how it is typed.
        "xnamex"
    } else if re!(r"(?i)^(?:(?:npm|pnpm|yarn|bun|deno|npx|node|uv|poetry|bundle exec|just|task|make|cargo|go|mvn|gradle|\./gradlew|dotnet|mix|flutter|swift|composer|python3?|php artisan|sh|bash)(?: run)? )?-{0,2}(?:m )?(?:[\w.-]*/)*(?:tests?|check|lint\w*|build|fmt|format|typecheck|tsc|compile|pytest|rspec|phpunit|phpstan|jest|vitest|eslint|stylelint|prettier|rubocop|ruff|mypy|clippy|shellcheck|vet)[:\w.-]*(?: [^&|;]*)?$").is_match(code)
        && !re!(r"(?i)\b(?:push|publish|deploy\w*|release|restart|reload|up|install|start|on|server)\b|s3://|\w@\w|\w:/").is_match(code)
    {
        "the build"
    } else if printed && (past_commit(code) || re!(r"--prod\b").is_match(code)) {
        "xpushx"
    } else if re!(r"^(?:\.{1,2}/|[~/]\S*(?:bin/|\.sh\b)|(?:bin|scripts?|tools?)/|(?:sudo|git|gh|glab|npm|npx|pnpm|yarn|bun|node|deno|docker|podman|kubectl|helm|systemctl|ssh|scp|rsync|curl|make|cargo|go|pip|python3?|uv|poetry|terraform|ansible[\w-]*|vercel|netlify|wrangler|firebase|heroku|fly|aws|gcloud|az) )").is_match(code)
        || printed && re!(r"^(?:[A-Z_][A-Z\d_]*=\S* )*[a-z][\w./+-]* \S").is_match(code)
    {
        "xcommandx"
    } else {
        "xnamex"
    }
}
/// The word that stands for a block of code left for after the change: one that
/// only holds commands. A log, or the source to correct, is none.
fn block(code: &str) -> &'static str {
    let code = re!(r"^```(?:[^\n`]*\n)?|```$").replace_all(code, "");
    let lines = code
        .lines()
        .map(|line| line.trim().trim_start_matches("$ "))
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .collect::<Vec<_>>();
    let kinds = lines.iter().map(|line| stand_in(line)).collect::<Vec<_>>();
    if lines.iter().any(|line| printed(line)) || kinds.contains(&"xnamex") {
        ""
    } else if lines.iter().any(|line| past_commit(line)) {
        "xpushx"
    } else if kinds.contains(&"xcommandx") {
        "xblockx"
    } else {
        ""
    }
}
/// The same text, where the branch or the tag a request names is not code.
fn unquoted(text: &str) -> std::borrow::Cow<'_, str> {
    re!(
        r"(?i)\b((?:merge|fusionne[rz]?|push|pousse[rz]?|rebase|tag)\b[^.!?;`\n]{0,40})`([\w./-]+)`"
    )
    .replace_all(text, "$1$2")
}
/// `after` reads it for what is left to do once the change is in. Commands count
/// then, and so does whatever looks like an order: this grants nothing.
fn typed_words(text: &str, after: bool) -> String {
    let text = re!(r"(?s)```.*?```").replace_all(text, |found: &regex::Captures| {
        format!("\n{}\n", if after { block(&found[0]) } else { "" })
    });
    let text = re!(r"(?ms)^[ \t]*/\*.*?\*/").replace_all(&text, "\n");
    let mut out = String::new();
    let (mut gap, mut asked) = (false, false);
    for line in text.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('>') || line.starts_with("```") || printed(line) {
            gap = true;
            continue;
        }
        let line = re!(r#"`[^`]*`|"[^"]*"|“[^”]*”|«[^»]*»"#).replace_all(
            line,
            |found: &regex::Captures| {
                if after {
                    stand_in(&found[0])
                } else {
                    "x"
                }
            },
        );
        let item = re!(r"^(?:[-*•+–]|\d{1,3} ?[.)/-])\s+").replace(&line, "");
        if item.len() < line.len() && !out.is_empty() && required(&fold(&item)) {
            gap = true;
            continue;
        }
        // The list under a question is what it asks about.
        if asked && !after && item.len() < line.len() {
            gap = true;
            continue;
        }
        asked = line.ends_with('?')
            && sentences(&fold(&line))
                .last()
                .is_some_and(|(s, _)| polite(s) == 0);
        // A line that goes on with the previous one is the same sentence.
        let fresh = gap
            || item.len() < line.len()
            || item.starts_with(char::is_uppercase)
            || after && {
                let item = fold(&item);
                order(&item, false) || outlasts(&item)
            };
        if !out.is_empty() {
            let open = !out.ends_with(['.', '!', '?', ':', ';', ',']);
            out.push_str(if fresh && open { ". " } else { " " })
        }
        out.push_str(&item);
        gap = false;
    }
    let out = fold(&out);
    // A generated file asks not to be edited by hand: this refuses no request.
    // "Review the generated client, don't edit" does.
    let out = re!(r"(generated\b(?:[^.!?;]|\.\w){0,160}[.,;:!) -]*)(?:please )?(?:do not|don't) (?:edit|modify|change|touch)(?: it)?(?: (?:this file|by hand|manually|directly))+(\s*(?:[.,;:!?)]|$))").replace_all(&out, "$1$2");
    let out = re!(r"((?:(?:^|[.;:!?] )code |\b(?:is |are |was |were |been |auto-?|automatically ))generated\b(?:[^.!?;]|\.\w){0,160}[.,;:!) -]*)(?:please )?(?:do not|don't) (?:edit|modify|change|touch)(?: it)?(\s*(?:[.,;:!?)]|$))").replace_all(&out, "$1$2");
    let out = re!(r"(\bgenere\w*\b(?:[^.!?;]|\.\w){0,160}[.,;:!) -]*)ne (?:pas )?(?:le |la |les )?(?:modifie|edite|change|touche)(?:r|z)?(?: pas)?(?: (?:ce fichier|a la main|manuellement|directement))+(\s*(?:[.,;:!?)]|$))").replace_all(&out, "$1$2");
    re!(r"((?:(?:^|[.;:!?] )code |\b(?:est |sont |ete |auto-?|automatiquement ))genere\w*\b(?:[^.!?;]|\.\w){0,160}[.,;:!) -]*)ne (?:pas )?(?:le |la |les )?(?:modifie|edite|change|touche)(?:r|z)?(?: pas)?(\s*(?:[.,;:!?)]|$))").replace_all(&out, "$1$2").into_owned()
}
/// "- Do not change anything until the user confirms", in the list that goes
/// with an order, says how the product behaves. It refuses nothing, unless it
/// speaks of the person who writes.
fn required(item: &str) -> bool {
    (refusal(item) || uncommitted(item))
        && re!(
            r"(?:^| )(?:on|upon|until|before|without|unless|if|when|once|si|avant|sans|tant que|quand|lorsque) \S"
        )
        .is_match(item)
        && !me(item)
}
/// Whether the person speaks of themselves.
fn me(text: &str) -> bool {
    re!(r"\b(?:i|i'\w+|me|my|we|we'\w+|us|je|j'\w+|moi|mon|ma|mes|nous)\b").is_match(text)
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
            // People leave out the comma: "non fais rien", "wait don't start".
            let bare = re!(r"^(?:(?:oui|non?|yes|ok|okay|bon|attends|attendez|wait|hey|merci|thanks|stop)\b[ -]*)+").replace(clause, "");
            let clause = bare.as_ref();
            // "Fix the tests, don't change the code" still orders something, and
            // "ne lance rien d'autre" only limits it.
            if re!(r"\b(?:rien (?:\w+ )?(?:d'autre|de plus)|aucun\w* (?:autre|tests?))\b").is_match(clause)
                || re!(r" (?:le|the) code$").is_match(clause) && clauses(text).any(|c| order(c, false))
            {
                return false;
            }
            [
                re!(r"^(?:surtout )?(?:ne |n')?(?:lance|confie|delegue|execute|demarre|implemente|code|reprends|relance|publie)\w* (?:surtout |absolument )?(?:rien|aucun|pas(?: (?:ca|cela|(?:le |ce |de )?ticket|la tache|l'agent|d'agent|le travail))?(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$))"),
                re!(r"^(?:surtout )?(?:ne |n')?(?:modifie|fais|change|touche|corrige)\w* (?:surtout |absolument )?(?:a )?(?:rien|pas|aucun fichier)(?: (?:ca|cela|le code|(?:les? |aux? |de )?fichiers?|le depot|de correction))?(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$)"),
                re!(r"^(?:surtout |merci de )?ne (?:pas|rien) (?:lancer|modifier|deleguer|executer|faire|changer|demarrer|implementer|coder)(?: (?:encore|maintenant|pour l'instant|pour le moment|avant|tant|sans)\b|$)"),
                re!(r"\bsans (?:rien (?:lancer|executer|modifier|deleguer|changer|demarrer|implementer|coder|faire)(?: (?:encore|maintenant|avant|tant|pour l'instant|pour le moment|du tout)\b|$)|(?:le |la |les )?(?:lancer|executer|demarrer|deleguer|implementer|coder|(?:modifier|changer|toucher) (?:le|au) code)(?: (?:encore|maintenant|avant|tant|pour l'instant|pour le moment)\b|$))"),
                re!(r"^(?:brouillon seulement|pas (?:de |d')?(?:lancement|implementation|correction)|pas encore(?: de (?:lancement|correction))?|pas maintenant)(?: (?:pour l'instant|pour le moment)\b|$)"),
                re!(r"^(?:(?:fais|prepare|ecris|redige|propose|donne|cree)(?:-moi)? )?(?:seulement|juste) un (?:plan|brouillon|ticket)\b"),
                re!(r"^(?:do not|don't|never) (?:run|start|launch|delegate|implement|execute|resume|publish)(?: (?:anything|it|this|that|them|these|those|any(?: \w+)?|the (?:jobs?|tasks?|tickets?|agents?|work)))?(?: (?:yet|now|for now|until|before|without)\b|$)"),
                re!(r"^(?:do not|don't|never) (?:change|edit|fix|touch|modify|do)(?: or \w+)*(?: (?:anything|any files?|the (?:code|files)))?(?: (?:yet|now|for now|until|before|without)\b|$)"),
                re!(r"^(?:do not|don't) (?:code|write (?:any |the )?code|make (?:any |the )?(?:changes?|edits?)|build(?: anything)?)(?: (?:yet|now|for now|until|before|without)\b|$)"),
                re!(r"^(?:draft only|not yet|not now)(?: for now\b|$)"),
                re!(r"^(?:just|only) (?:explain|plan|draft)\b"),
                re!(r"\bwithout (?:starting|running|making changes|changing anything)(?: (?:yet|now)\b|$)"),
            ]
            .iter()
            .any(|rule| rule.is_match(clause))
        })
}
/// "Edit it directly in my checkout", "fais-le dans mon dossier", "no ticket":
/// the change belongs in their own files. "Add a discount in my checkout" and
/// "a message for visitors without a ticket" speak of the product.
fn in_place(clause: &str) -> bool {
    re!(r"^(?:work|do (?:it|this|that|everything)|make (?:it|this|that|(?:the|your|all|these|those) (?:\w+ )?(?:changes?|edits?|fix(?:es)?))|(?:edit|change|modify|fix|update)(?: (?:it|this|that|them|everything|(?:the|these|those|my) (?:files?|code)))?|travaille|fais(?:-(?:le|la|les))?(?: (?:ca|tout|(?:la|les|tes|ces) (?:modif\w*|changements?|corrections?)))?|(?:modifie|corrige|edite|change)(?:-(?:le|la|les))?(?: (?:ca|tout|(?:le|les|mes) (?:fichiers?|code)))?) (?:directly |straight |right |directement )?(?:in|into|inside|dans) (?:my|mon) (?:own |local |project |current |propre )?(?:folder|working (?:tree|copy|directory|folder)|directory|clone|checkout|dossier|repertoire|arbre de travail)(?: (?:local|courant|actuel|du projet|de travail|directement|directly))?$").is_match(&clause[polite(clause)..])
        || re!(r"^(?:(.+?) )?(?:directly|straight|directement) (?:in|into|inside|dans) (?:my|mon|mes) (?:own |local |project |current |propre )?(?:folder|files|working (?:tree|copy|directory|folder)|directory|clone|dossier|fichiers|repertoire|arbre de travail)(?: (?:local|courant|actuel|du projet|de travail))?$").captures(clause).is_some_and(|m| m.get(1).is_none_or(|head| order(head.as_str(), false)))
        || re!(r"^(?:(?:do not|don't) (?:use|create|open|make)|no|without|(?:ne |n')?(?:utilise|cree|ouvre|fais) pas|pas|sans)(?: (?:an?|any|the|de|d'|un))? (?:relais |separate |new )?(?:tickets?|worktrees?)$").is_match(clause)
}
/// They want the change in their own files, without a commit. A ticket always
/// ends with one. "Never commit without running the tests" or "on main" is a
/// rule the ticket already keeps, "a repository without commits" its subject.
fn uncommitted(text: &str) -> bool {
    let subject = re!(
        r"\b(?:repo(?:s|sitory|sitories)?|branch(?:es)?|projects?|folders?|clones?|checkouts?|days?|weeks?|users?|authors?|members?|ones?|modes?|options?|buttons?|pages?|versions?|commands?|flags?|depots?|branches?|projets?|dossiers?|jours?|semaines?|auteurs?|membres?|boutons?|commandes?) (?:without|sans)\b|\b(?:mode|option|button|page|version|command|flag|way|bouton|commande|facon|moyen) (?:to|that|which|pour|de|qui) .*(?:without|sans)\b"
    );
    // "Warn when they leave without committing" describes the product. It
    // must bear on the order itself, or stand alone.
    let bears = |clause: &str| {
        let head = re!(r" ?\b(?:without|sans) .*$").replace(clause, "");
        head.is_empty()
            || (order(&head, false)
                || goes(&head)
                || re!(r"^(?:leave|laisse|i (?:want|need)|i'd like|je (?:veux|voudrais)|il (?:faut|faudrait))\b").is_match(&head))
                && !re!(r"\b(?:when\w*|where|if|while|that|which|who|quand|si|ou|lorsqu\w*|qui|qu'\w+|que)\b").is_match(&head)
    };
    // "Fix the header don't commit": the order ends where the refusal begins.
    fn joined(clause: &str) -> Option<&str> {
        let m = re!(
            r"^(.+?) ((?:(?:do not|don't|never|ne|pas de) |n')\S.*|commit\w* (?:pas|rien)\b.*)$"
        )
        .captures(clause)?;
        let (head, tail) = (m.get(1)?.as_str(), m.get(2)?.as_str());
        let told = re!(
            r"\b(?:when\w*|where|if|while|that|which|who|they|people|users?|members?|we|you|quand|si|ou|lorsqu\w*|qui|qu'\w+|que|ils|elles|on)\b"
        );
        (order(head, false) && !told.is_match(head)).then_some(tail)
    }
    clauses(text).flat_map(|clause| [Some(clause), joined(clause)]).flatten().any(|clause| {
        [
            re!(r"^(?:do not|don't) (?:make (?:a|any) )?commits?(?: (?:or|nor) push)?(?: (?:anything|it|this|that|them|these|(?:the|my|your|any) changes?|yet|now|for now|for me))*(?: (?:until|before|unless|without) (?:i|we|my|me|asking)\b.*)?$"),
            re!(r"^never (?:make (?:a|any) )?commits?(?: (?:or|nor) push)?(?: (?:anything|it|this|that|them|these|(?:the|my|your|any) changes?|for me))*$"),
            re!(r"^no commits?(?: (?:yet|for now|now))?$"),
            re!(r"^(?:leave|keep) (?:it |them |this |that |everything |(?:the|my|your) (?:changes?|files?|work) )?uncommitted\b"),
            re!(r"^(?:i'll|i will) (?:do the )?commit(?: (?:it|this|that|them|everything|myself|later|(?:the|my) changes?|(?:when|once|after|if)\b.*))*$"),
            re!(r"^(?:surtout )?(?:ne |n')?commit(?:e|es|ez|te|tes|tez|ter|er)? (?:surtout )?(?:pas|rien)(?: (?:ca|encore|maintenant|tout de suite|pour l'instant|pour le moment))*(?: (?:avant|tant|sans)(?: que)? (?:je|j|on|mon|ma|me|m)\b.*)?$"),
            re!(r"^(?:surtout )?ne (?:pas|rien) commit\w*(?: (?:encore|maintenant|pour l'instant|pour le moment))?$"),
            re!(r"^(?:surtout )?(?:(?:ne |n')?(?:fais|cree)\w* (?:pas|aucun)|pas) (?:de |d')?commits?(?: (?:encore|maintenant|tout de suite|pour l'instant|pour le moment))*$"),
            re!(r"^je (?:m'occupe du commit|(?:le |les )?commit\w* moi-meme)\b"),
        ]
        .iter()
        .any(|rule| rule.is_match(clause))
            || in_place(clause)
            || re!(r"\b(?:without (?:a |any )?commit(?:s|ting)?(?: (?:anything|it|this|that|them|(?:the|my|any) changes?))?|sans (?:faire de |aucun |rien |le |les )?commit\w*)$").is_match(clause)
                && !subject.is_match(clause)
                && bears(clause)
    })
}
/// An order to commit or deliver the work itself. "Merge the two columns" and
/// "the shipping address" speak of the product.
fn delivers(text: &str) -> bool {
    clauses(text).any(|clause| {
        let clause = re!(r"^(?:(?:ok|okay|fine|good|great|perfect|yes|now|also|just|oui|bon|parfait|maintenant|aussi|juste|vas-y|go ahead)[ ,]+)+").replace(clause, "");
        re!(r"^(?:(?:commit(?:e|er|es|ez|te|ter|tes|tez)?|push|ship|deliver|merge|integrate|land|(?:livre|integre|pousse|fusionne)[rz]?)(?:-(?:le|la|les))?(?: (?:it|this|that|them|everything|all|(?:the|this|your|my) (?:\w+ )?(?:changes?|work|ticket|fix)|ca|cela|tout|les? changements?|le ticket|(?:le|ton) travail))?|(?:make|do|create|fais|faire|cree)(?:-moi)? (?:an?|the|un|le) commit)(?: (?:now|please|for me|as is|maintenant|stp|svp|tel quel|(?:to|into|on|in|dans|sur|vers) (?:main|master|origin|production|(?:the|la) (?:\w+ )?branche?)))*$|^commit(?:e|er)?(?: (?:it|this|that|them|everything|ca|tout))? (?:with|as|avec|sous)\b").is_match(&clause[polite(&clause)..])
    })
}
/// Speaks of something past the commit: a push, a pull request, a release. Then
/// an approval may leave work to do, and what is left is for the model to read.
pub(crate) fn past_commit(text: &str) -> bool {
    let text = fold(text);
    // "Go for the release" orders it. "For the next release" tells when, and
    // "the next release needs" why.
    re!(r"\b(?:go|parti) (?:for|pour) (?:the |la )?release\b").is_match(&text)
        || ships(&re!(r"\b(?:for|pour) (?:the |this |our |your |la |cette |notre )?(?:next |same |coming |upcoming |current |prochaine |meme )?release\b|\b(?:the|this|our|la|cette|notre) (?:next |coming |upcoming |prochaine )?release (?:needs?|contains?|contient|a besoin)\b").replace_all(&text, " "))
}
/// The same whatever is said of a release.
fn ships(text: &str) -> bool {
    // "The push notifications", "the publish button" speak of the product.
    let text = re!(r"\bpush(?:es|ed)? (?:notifications?|buttons?|messages?|the \w+ (?:down|up|left|right))\b|\bnotifications? push\b|\b(?:bouton|button|date|page|notes?|etat|status|state|statut) (?:de |of |to |la |the )*(?:push|publi\w*|release|deploy\w*|deploi\w*)\b|\b(?:release|publish(?:ing)?|deploy(?:ment)?) (?:dates?|buttons?|pages?|notes?|status|states?|forms?)\b").replace_all(text, " ").into_owned();
    re!(r"\b(?:push\w*|pousse[rz]?|(?:tu|vous) pousse\w+|mises? en (?:prod\w*|ligne)|roll(?:ed|ing)? (?:(?:it|this|that|them|everything) )?out|(?:re-?)?(?:deploy\w*|deploi\w*|publish\w*|publi(?:e|er|es|ez))|releases?|pull requests?|merge requests?|[pm]rs?|(?:merge|fusionne[rz]?)\b[^.!?;]{0,40}\b(?:to|into|in|on|dans|sur|vers|avec) (?:(?:the |la )?(?:[\w./-]+ )?branche?|main|master|trunk|develop\w*|staging|prod\w*)|(?:put|get|bring|land|commit\w*|integrate|integre[rz]?|mets?|mettre|mettez|passe[rsz]?)\b[^.!?;]{0,40}\b(?:to|into|in|on|onto|dans|sur|vers) (?:main|master|trunk))\b").is_match(&text)
}
/// A push, a release or anything else they refuse. "Don't push before I
/// approve" still tells what follows.
fn declined(clause: &str) -> bool {
    let body = clause[polite(clause)..].trim_start();
    re!(r"^(?:(?:surtout|please|just) )*(?:(?:do not|don't|never|not|no|without|sans|aucune?|jamais) |pas (?:de |d')|(?:ne |n')?[\w'-]+ (?:surtout )?(?:pas|rien|jamais)\b)").is_match(body)
        && !re!(r"\b(?:until|before|unless|avant|tant que|jusqu'a|(?:without|sans) (?:my|asking|mon|me))\b").is_match(body)
        // "Don't hesitate to push", "no need to wait", "no PR just push" and
        // "you haven't pushed anything" ask for it.
        && !re!(r"\b(?:hesit\w+|wait|m'attends?|attendre|(?:pr|pull request) (?:just |directly |directement |direct )?(?:push|pousse)\w*)\b|^(?:\w+ )?(?:(?:n'|t')?(?:as|avez|a|ont)|have|has|haven't|hasn't|didn't) (?:toujours |encore |still )?(?:not |pas |rien |jamais )").is_match(body)
}
/// "Done, proceed": the work can begin, or go on.
fn goes_on(clause: &str) -> bool {
    re!(r"^(?:start|launch|run|lance[rz]?|continue[rz]?|proceed|resume|carry on|keep going|go on|move on|poursuis|enchaine[rz]?|reprends?)(?:[- ](?:it|that|this|le|la|les|ca))?$")
        .is_match(clause[polite(clause)..].trim_start())
}
/// Whether a request goes on after the change itself. An approval that nobody
/// answers would lose the rest, so any doubt counts.
fn onward(text: &str) -> bool {
    // "Tell me when it's done": they read the reply anyway.
    let text = re!(r"\b(?:let (?:me|us) know|(?:tell|notify|ping|warn|inform|message|text|e?mail|remind) (?:me|us)|(?:dis|previens|avertis|informe|rappelle|ecris|envoie|fais)[- ](?:moi|nous)(?: signe| savoir)?)\b").replace_all(text, "x");
    // "Add a command: `tool unused`", "it fails with: `tool report`".
    let text = re!(r"\b((?:add|create|implement|write|support|ajoute[rz]?|cree[rz]?|implemente[rz]?|ecris)(?: (?:an?|the|this|new|one|more|second|une?|la|le|cette|nouvelle|nouveau|small|little|cli))* (?:commands?|commandes?|sub-?commands?|sous-commandes?|scripts?|options?|flags?)|(?:shows?|shown|seen|visible|fails?|failing|crash\w*|breaks?|happens?|reproduc\w*|reproduis\w*|echoue\w*|plante\w*)(?: (?:up|it|this|le|la))? (?:with|by|avec|en lancant)|(?:to|pour|steps to|how to) (?:reproduce|reproduire|repro)) ?: ?xcommandx\b").replace_all(&text, "$1");
    let mut text = re!(r"\b(?:without|sans) (?:(?:any|an?|the|faire|de|la|le|une?) )*(?:push\w*|pousse[rz]?|(?:re-?)?(?:deploy\w*|deploi\w*|publish\w*|publi\w*)|releas\w*|(?:pull|merge) requests?|[pm]rs?)\b").replace_all(&text, " ").into_owned();
    let refused = clauses(&text)
        .filter(|clause| declined(clause))
        .map(str::to_owned)
        .collect::<Vec<_>>();
    for clause in refused {
        text = text.replacen(&clause, " ", 1)
    }
    let text = text.as_str();
    let short = text.split(' ').count() < 12
        && !clauses(text).any(|clause| order(clause, false) && !goes_on(clause));
    // An order to follow, and not what the product does by itself.
    let order_of_theirs = |clause: &str| {
        outlasts(clause)
            && !(short && goes_on(clause))
            && !clause.ends_with("xblockx")
            && !re!(r"\b(?:users?|members?|clients?|customers?|players?|visitors?|buttons?|pages?|timers?|on (?:click|save|submit|load|error|change|focus|blur|close|open|scroll|hover|start|exit|\w+ing)|utilisateurs?|membres?|joueurs?|visiteurs?|boutons?|au clic)\b").is_match(clause)
            && (!re!(r"\b(?:when|if|quand|si)\b").is_match(clause)
                || re!(r"\b(?:when|if|quand|si) (?:(?:it|that|this|all|everything|c|tout)(?:'s|'est| is| est)? )?(?:in|merged?|mergee?|done|ready|approved|integrated|integree?|bon|ok|finie?|prete?|validee?)\b").is_match(clause))
    };
    past_commit(text)
        || [
            re!(r"\b(?:ship|sen[dt]|envoie[rsz]?|envoyer)(?:-(?:le|la|les))?(?: (?:it|this|that|them|everything|ca|cela|tout)\b|$|[.,;!])|\b(?:envoie[rsz]?|envoyer)-(?:le|la|les)\b"),
            re!(r"\b(?:put|get|take|bring|make|go|goes|mets?|met(?:s|tre|tez)|passe[rsz]?|envoie[rsz]?|balance[rz]?|bascule[rz]?)\b[^.!?;]{0,40}\b(?:prod|production|live|online|staging|preprod|en ligne)\b"),
            re!(r"\b(?:test|teste[rz]?|try|check|verify|verifie[rz]?)\b[^.!?;]{0,30}\b(?:in|on|en|sur|the|la) (?:prod|production|staging|preprod)\b"),
            re!(r"\b(?:to|on|sur|vers) (?:origin|upstream|github|gitlab)\b"),
            re!(r"\b(?:ship|deliver|livre[rz]?)\b[^.!?;]{0,40}\b(?:prod|production|live|online|staging|preprod|en ligne)\b"),
            re!(r"\b(?:restart|redemarre[rz]?|relance[rz]?|migrate|notify|previens|rebase|cherry-?pick|backport|tag(?:ue[rz]?)?(?: (?:it|the|this|la|le|v?\d)|-(?:le|la))|(?:cut|sors|sortir) (?:(?:an?|the|la|une) )?(?:(?:new|nouvelle) )?(?:version|v?\d))\b"),
            re!(r"\b(?:close|clos|ferme[rz]?|cloture[rz]?|resolve) (?:the |l'|le |la )?(?:issue|ticket|task|tache|#)"),
        ]
        .iter()
        .any(|rule| rule.is_match(text))
        || sentences(text).iter().any(|(s, _)| {
            tied(s).is_some_and(|rest| {
                clauses(&rest).any(|c| order(c, false) || reads(c) || outlasts(c))
            })
        })
        || re!(r"\b(?:then|afterwards?|after that|(?:after|apres) (?:the |le |la |l')?(?:merge|commit|integration|fusion)|finally|once \w+(?:'s| is| are)? \w+|puis|ensuite|enfin|apres ca|une fois \w+|(?:once|when|as soon as|after|quand|des que|lorsque|une fois)(?: que)? (?:(?:it|that|this|everything|all|c|tout|(?:the|le|la) (?:change|fix|work|commit|ticket|branch|changement|correctif|branche))(?:'s|'est| is| has been| est| sera)? )?(?:merged?|mergee?|integrated|landed|committed|done|in|ready|finished|integree?|fusionnee?|finie?|faite?|prete?|bon|termine))\b[, ]*").split(text).skip(1).any(|rest| {
            clauses(rest).find(|clause| !clause.is_empty()).is_some_and(|clause| outlasts(clause) || ships(clause))
        })
        // "Clear the cache afterwards", or a push after a comma.
        || clauses(text).any(|clause| {
            re!(r"^(?:(?:run|do|execute[rz]?|lance[rz]?|fais) )?xpushx(?:$| (?:when|once|after\w*|on|to|for|quand|apres|ensuite|sur|vers|pour)\b)").is_match(clause)
                || re!(r"^(.+?) (?:afterwards?|after that|ensuite|apres(?: ca)?)$").captures(clause).is_some_and(|m| outlasts(&m[1]))
        })
        // "Tell the team" after a comma, "and", "+" or on its own, unless the
        // product does it: "when a loan is saved, clear the field".
        || sentences(text).iter().enumerate().any(|(n, (s, _))| {
            !re!(r"^(?:when\w*|if|each time|every time|quand|si|lorsqu\w*|a chaque|chaque fois)\b").is_match(s)
                && s.split(['+', '&'])
                    .flat_map(clauses)
                    .filter(|clause| !clause.is_empty())
                    .skip(usize::from(n == 0))
                    .any(order_of_theirs)
        })
}
/// "Once approved" or "après ma validation": what ties the rest of a sentence
/// to the approval.
pub(crate) fn approved() -> &'static regex::Regex {
    re!(
        r"(?i)\b(?:(?:after|once|when|as soon as|until|on|upon) (?:(?:you|i)(?:['’]ve| have)? |your |my |the |it(?:['’]s| is) )?(?:approv|validat|accept|go[- ]ahead)|(?:(?:apr[èe]s|une fois|dès|quand|lorsque) (?:que |qu['’])?|des (?:que |qu['’]))(?:tu |ton |ta |vous |votre |je |mon |ma |c['’]est |la |l['’])?(?:j['’])?(?:auras |aurez |aurai |as |ai |avez )?(?:approuv|approb|valid|accord|accept|feu vert)|(?:after|once|when|as soon as|on|upon|with|pending) (?:your|my) (?:ok|yes|go|approv|green light)|(?:apr[èe]s|d[èe]s|avec|sur) (?:ton|votre|mon) (?:ok|oui|go)\b|(?:after|once|when|as soon as|if) (?:you|i) (?:say (?:yes|so|ok)|agree|confirm|approv)|(?:quand|une fois|si|d[èe]s) (?:que |qu['’])?(?:tu|je|vous) (?:me |te )?(?:dis|dites|valid|approuv|confirm)|(?:approve|validate|valide|approuve)(?:[- ](?:it|this|that|le|la))? (?:and|et)\b)\w*(?: (?:it|this|that|the|le|la|ce|cette|l['’])? ?(?:commits?|changes?|tickets?|delivery|modification|changement|livraison))?"
    )
}
/// What a sentence says beside that. Nothing when it ties nothing to it.
fn tied(s: &str) -> Option<String> {
    approved()
        .is_match(s)
        .then(|| approved().replace_all(s, ",").into_owned())
}
/// What follows a "then" and can only be done once the change is in: a restart,
/// a word to someone, the next ticket. "Then the total is rounded" tells how
/// the product behaves, and "then run the tests" belongs to the ticket.
fn outlasts(clause: &str) -> bool {
    let body = clause[polite(clause)..].trim_start();
    let own = re!(
        r"^(?:tell (?:me|us)|dis[- ](?:moi|nous)|(?:re)?(?:run|launch|start|lance[rz]?) (?:(?:the|all|every|its|your|les?|la|tous|toute|tes) )*(?:[\w-]+ ){0,2}(?:tests?|checks?|lint\w*|builds?|suite|specs?|controles?|verifications?))\b"
    );
    // A test or a build on their server is not one of its steps.
    let away = re!(
        r"\b(?:on|in|to|sur|dans|en|vers) (?:(?:the|my|our|your|a|le|la|les|mon|ma|notre|un|une) )?(?:[\w-]+ )?(?:servers?|serveurs?|machines?|prod|production|staging|preprod|vps)\b"
    );
    if away.is_match(body)
        && re!(r"^(?:copy|copie[rz]?|transfer|transfere[rz]?|pull)\b").is_match(body)
    {
        return true;
    }
    (!own.is_match(body) || away.is_match(body))
        && re!(r"(?x)^(?:
        (?:re)?(?:start|launch|run|install)|reload|reboot|clear|flush|purge[rz]?|vide[rz]?|ask|demande[rz]?|tell|inform|warn|ping|message|e?mail|post|announce
        |comment\ (?:on|under|in)|(?:reply|respond|answer)\ to|repond(?:s|re|ez)\ (?:a|au|aux|sur|dans)|remind|schedule|watch|monitor|upload|sync|continue|carry\ on|keep\ going|move\ on
        |go\ (?:on|back|to)|resume|proceed|switch\ to|do\ the\ (?:next|other)
        |(?:the\ )?next\ (?:one|ticket|task|job|issue|item|step|phase)
        |(?:re)?(?:demarre|lance|installe)[rz]?|recharge[rz]?|installation|dis|avertis|informe[rz]?|poste[rz]?
        |commente[rz]?|annonce[rz]?|rappelle|planifie[rz]?|surveille[rz]?|televerse[rz]?|synchronise[rz]?
        |continue[rz]|poursuis|enchaine[rz]?|reprends?|occupe-toi
        |(?:passe|bascule|retourne)[rz]?\ (?:a|au|aux|sur|vers)
        |attaque[rz]?\ (?:la|le|les|l')\ ?(?:suite|suivante?s?|prochaine?s?|autres?|tickets?|taches?)
        |(?:la|le|les|au|aux)\ (?:suite|suivante?s?)
        |(?:stop|arrete[rz]?|coupe[rz]?)\ (?:the|les?|la|l')
        |(?:delete|remove|drop|supprime[rz]?|efface[rz]?)\b.{0,30}\b(?:branch(?:es)?|branches?|worktrees?|tags?)
        |(?:update|mets?\ a\ jour)\b.{0,30}\b(?:issue|ticket|board|server|serveur|machines?|app|appli)
        |(?:send|envoie[rsz]?|envoyer|write|ecri(?:s|re|vez))\b.{0,40}\b(?:e?-?mails?|messages?|courriels?|slack|sms)
        |let\ [\w'-]+(?:\ [\w'-]+)?\ know|(?:write|ecri(?:s|re|vez))\ (?:to|a|au|aux)
        |(?:reply|respond|answer|repond(?:s|re|ez))\ (?:to|on|in|a|au|aux|sur|dans)
        # Only a command, printed as code.
        |(?:(?:run|execute[rz]?|do|fais)\ )?x(?:command|push|block)x$
        )(?:\b|$)").is_match(body)
}
/// What becomes of the delivery, or of other work. It changes nothing in what
/// is on the table.
fn fate(text: &str) -> bool {
    ships(&fold(text))
        || re!(r"\b(?:merg\w*|fusionn\w*|integrat\w*|integr(?:e|er|es|ez)|land|ship|commit\w*|deliver\w*|livr(?:e|er|es|ez|aisons?)|accept\w* (?:it|this|that|the|le|la|les|cette|ce)|(?:tag|tague[rz]?|install|installe[rz]?)(?: (?:it|this|that)|-(?:le|la|les))|move on|carry on|pass(?:e|er|es|ez) (?:a|au|aux)|prod|production|live|online|en ligne|(?:other|another|next|autres?|prochaine?|suivante?) (?:one|tickets?|jobs?|tasks?|taches?)|(?:ticket|tache|livraison) (?:suivante?|d'avant)|after (?:that|this|it)|once \w+|apres ca|une fois \w+)\b").is_match(text)
}
/// An order that gives up the work on the table as a whole: its ticket, its
/// commit, its change. "Drop the command" corrects it.
fn drops(clause: &str) -> bool {
    let clause = re!(r"^(?:(?:non?|yes|oui|ok|okay|d'accord|and|also|then|now|just|so|on|we|et|aussi|puis|maintenant|alors|donc|juste|plutot)\b[ ,-]*)+").replace(clause, "");
    re!(r"^(?:(?:drop|cancel|discard|abandon|scrap|reject|revert|undo|delete|remove|skip|forget|close|annule[rsz]?|abandonne[rsz]?|supprime[rsz]?|retire[rsz]?|jette[rsz]?|refuse[rsz]?|rejette[rsz]?|oublie[rsz]?|ferme[rsz]?|laisse[rsz]? tomber)(?:-(?:le|la|les))?(?: (?:about |all |the |this |that |these |my |your |whole |tous |toute? |les? |la |l'|cet(?:te)? |ces? |ton |ta |tes )*(?:tickets?|commits?|changes?|changements?|modifications?|livraisons?|delivery|work|travail|everything|all|tout|one|it|that|this|ca|cela|r-[0-9a-f]{10}))?)$").is_match(&clause[polite(&clause)..])
}
/// The same beyond doubt: "yes, delete it" may be for a file of theirs.
fn gives_up(clause: &str) -> bool {
    drops(clause)
        && re!(r"\b(?:cancel|discard|abandon\w*|scrap|revert|undo|annul\w*|laisse[rsz]? tomber|tickets?|commits?|changes?|changements?|modifications?|livraisons?|delivery|r-[0-9a-f]{10})\b").is_match(clause)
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
    re!(r"^(?:no (?:problem|worries)|(?:pas de|aucun) (?:souci|probleme)s?)$").is_match(s) ||
    !re!(r"^ca marche (?:toujours |encore )?(?:pas|plus|mal|que|sauf)\b").is_match(s)
        && re!(r"^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)|i(?:'ve| have)? (?:reviewed|checked|inspected)|merci|thanks?|thank you|looks good|ca marche)\b").is_match(s)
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
    let rest = re!(r"^(?:(?:les?|la|ce|cet|cette|ces|mon|ma|mes|tous|toutes|the|this|that|these|those|my|your|all|any|every|full|whole|last|latest|current|pending|other|first|second|next|previous|running|active|both|two|three|background|deux|trois|derni(?:er|ere)s?|autres?|prochaine?) |l')+").replace(rest, "");
    let bare = re!(
        r"^(?:(?:it|that|this|them|everything|all|ones?|there|here|now|please|again|for now|for today|right now|right away|immediately|tonight|for tonight|until (?:tomorrow|later|monday)|ca|cela|tout|les?|la|toi|stp|svp|maintenant|encore|immediatement|tout de suite|pour l'instant|pour le moment|pour aujourd'hui|(?:pour )?ce soir|jusqu'a (?:demain|plus tard|nouvel ordre))(?: |$))*$"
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
    // "What you are doing", "editing files", "the header ticket": to stop.
    let doing = re!(
        r"^(?:(?:what|whatever|everything|anything|(?:tout )?(?:ce )?que) (?:you|you're|tu)\b|(?:doing|editing|changing|modifying|writing|touching|de (?:modifier|changer|toucher|faire|coder)) (?:it|that|this|things|anything|everything|(?:the |my )?(?:code|files?)|ca|cela|tout|(?:le |les |mes |au |aux )?(?:code|fichiers?))$|(?:[\w'-]+ ){0,3}(?:tickets?|jobs?|(?:sub)?agents?|workers?|runs?|sessions?|tasks?|taches?|implementation|execution|builds?|tests?|correction|fix|review|relecture|travail|work)(?: (?:now|please|for now|first|immediately|in the background|stp|svp|maintenant|tout de suite|en cours|en arriere-plan))*$)"
    );
    bare.is_match(&rest)
        || named.is_match(&rest)
        || shown.is_match(&rest)
        || stop && (halted.is_match(&rest) || doing.is_match(&rest))
}
fn stops(s: &str) -> bool {
    let head = re!(r"^(?:(?:please|stp|tu peux|can you|peux-tu|ok|okay|non?|bon|attends|wait|hey|actually|en fait|finalement|merci|thanks|enough|c'est bon)[ ,]+)*").find(s).map_or(0, |m| m.end());
    let s = &s[head..];
    re!(r"^(?:stop|pause|suspends?|arrete|arreter|interromps|mets?(?:-le| (?:ca|tout|le (?:ticket|travail)|la tache|les tickets))? en pause|halt|interrupt)\b")
        .find(s)
        // "Stop you are on the wrong file" goes on with a sentence of its own.
        .is_some_and(|m| relais_work(&s[m.end()..], true) || re!(r"^ (?:(?:tout|ca|it|all) )?(?:c'est|ca|tu|t'as|je|j'ai|you|you're|this is|that's|it's|i|i'm|wrong|mauvais)\b").is_match(&s[m.end()..]))
        || re!(r"^(?:cancel|kill|annule[rz]?|stoppe[rz]?) (?:(?:le|la|les|ce|cette|mon|the|this|that|all|every|tous|current|running) )+(?:tickets?|jobs?|runs?|agents?|workers?|travail|tache)$").is_match(s)
}
fn opens(s: &str) -> bool {
    re!(r"^(?:(?:peux-tu|tu peux|stp|can you|could you|please) )?(?:ouvre|rouvre|(?:re-?)?montre(?:[- ]moi)?|(?:re-?)?affiche|fais(?:[- ]moi)? voir|(?:je peux|on peut|puis-je|can i|could i|may i|let me) (?:re)?(?:voir|see)|reviens sur|donne[- ]moi acces(?: aux?)?|open|reopen|show(?: me)?|go to|attach to)\b")
        .find(s)
        .is_some_and(|m| relais_work(&s[m.end()..], false))
}
/// How far the words that only make a request polite go.
fn polite(s: &str) -> usize {
    re!(r"^(?:(?:can|could|would|will) (?:you|u)|you (?:can|could|should|must|may)|i(?:'d| would) like you to|i (?:want|need) you to|let's|make sure to|don't forget to|remember to|go ahead and|(?:est-ce que )?tu (?:peux|pourrais)|(?:peux|pourrais)[- ]tu|tu veux bien|tu dois|je veux que tu|j'aimerais que tu|il (?:faut|faudrait)(?: que tu)?|faut|on va|merci (?:de|d')|pense a|n'oublie pas (?:de|d'))(?: (?:also|now|please|just|then|instead|aussi|maintenant|juste|ensuite|plutot|stp))*(?: (?:me|le|la|les|y|en)\b| (?:l|m)')? ?").find(s).map_or(0, |m| m.end())
}
/// Whether a clause orders a change or a start. A question only does so when
/// it is a request put politely.
fn order(clause: &str, asks: bool) -> bool {
    let clause = clause.trim_matches([' ', '-']);
    let clause = re!(r"^(?:(?:and|also|then|now|so|next|please|but|however|though|only|first|finally|instead|rather|just|well|et|aussi|puis|ensuite|maintenant|alors|donc|du coup|stp|svp|s'il te plait|mais|par contre|en revanche|cependant|toutefois|sinon|seulement|d'abord|enfin|plutot|juste)\b[ ,-]*)+").replace(clause, "");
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
        |shorten|lengthen|lower|raise|flip|tweak|tidy|polish|rework|rephrase|reword|shrink|enlarge|widen|darken|lighten
        |duplicate|copy|debug|refresh|reorder|unify|start\ over|do\ over
        |(?:run|resume|do)\ (?:it|this|that|them|both|all|the\ same|option)|(?:the\ )?same\ (?:for|in|with|thing))
        |(?:corrige|repare|regle|ajoute|insere|retire|enleve|supprime|efface|change|modifie|remplace|renomme
        |deplace|cree|genere|regenere|implemente|code|refactorise|nettoie|simplifie|utilise|passe|migre|installe
        |configure|branche|connecte|active|desactive|autorise|refuse|rejette|accepte|gere|garde|conserve|restaure
        |applique|ajuste|adapte|aligne|centre|augmente|limite|separe|decoupe|fusionne|regroupe|cache|masque
        |affiche|montre|trie|filtre|documente|termine|complete|ameliore|optimise|retourne|enregistre|stocke
        |exporte|importe|nomme|appelle|declare|commente|precise|indique|empeche|evite|bloque|traite|marque|lance|relance|demarre|arrete
        |vire|rajoute|bouge|decale|inverse|bascule|copie|colle|coupe|allege|allonge|rallonge|arrange|reorganise|reformule
        |uniformise|debogue|refacto|degage|verrouille|etoffe|epure|recommence|recupere|raccourci)[rsz]?|maj
        |mets?|mettre|remets?|remettre|fais|faire|refais|refaire|ecris|ecrire|reecris|construis|construire
        |convertis|convertir|interdis|etends|etendre|reduis|reduire|arrondis|arrondir|extrais|extraire|traduis
        |traduire|finis|finir|inclus|inclure|exclus|exclure|renvoie|renvoyer|rends|rendre|reprends
        |reprendre|prevois|occupe-toi|annule\ (?:les?|la|l'|ce|cette)|idem|pareil\ (?:pour|dans)
        |(?:la\ )?meme\ chose
        )\b").is_match(body);
    let told = re!(
        r"^(?:keep (?:me|up|in mind|going)|(?:fais|faire|do) (?:comme (?:tu|vous)|au mieux|what(?:ever)? |as you )|use your (?:own )?judge?ment|show me|montre[- ]moi|make sense|(?:make|write|create|fais|ecris)(?:[- ]moi)? (?:an?|une?|the|le|la) (?:plan|list|summary|liste|resume|point|synthese|revue)|(?:re)?lancer? (?:les?|la) (?:tests?|suite|controles?|specs?))\b"
    );
    // "Format is wrong" and "code 500" tell, "format the total" orders.
    let tells = re!(
        r"^(?:correct|clean|complete|set|separate|open|build|format|code|name|exact)(?:$| (?:ok|now|enough|as is)\b)|^(?:changes?|edits?|comments?|fixes|updates?)(?:$| (?:needed|required|necessary|approved|ok|okay|fine|good|looks?|are|from|at|here|please)\b)|^\S+ (?:pas|rien|jamais)\b|^\S+ (?:is|are|was|were|has|had|does|doesn't|isn't|aren't|should|must|will|of|passes|fails|looks?|works?|worked|seems?|succeeds|succeeded|breaks|broke|crashes|crashed|takes|took|(?:passed|failed)(?:$| (?:again|now|on|at|with|for|because|since|too|this|every|each)\b)|est|sont|n'est|ne|doit|passe|passent|echoue|echouent|marche|marchent|fonctionne|semble|plante|prend)\b|^(?:code|build|log|format) #?\d"
    );
    // "Let's do the profile page" asks for work, "do the tests pass" does not.
    let action = action
        || polite > 0
            && re!(r"^(?:do|tackle|attaque[rz]?) (?:the|an?|les?|la|l') ?\w").is_match(body);
    action && !told.is_match(body) && !tells.is_match(body) && !stops(body) && !opens(body)
}
/// What a sentence after a question asks of the answer, not of the work.
fn shapes(s: &str) -> bool {
    let s =
        re!(r"^(?:(?:please|and|but|just|also|stp|svp|et|mais|juste|aussi)[ ,]+)+").replace(s, "");
    [
        re!(r"^(?:(?:keep|make) (?:it|this|(?:your|the) answer)|be|stay|fais(?:-(?:le|la)| ca)?|reste|sois|garde(?:-(?:le|la)| ca)?) (?:(?:very|as|more|quite|really|tres|plus|bien|assez) )?(?:short|brief|simple|concise|clear|quick|precise|specific|high[- ]level|courte?|bref|breve|concis|claire?|rapide|precise?|synthetique)\b"),
        re!(r"^(?:use|utilise|emploie|avoid|evite) (?:(?:simple|plain|short) (?:words?|terms?|language|english|french|sentences?)|des mots|un langage|(?:le )?jargon|(?:les )?details?)\b"),
        re!(r"^(?:include|add|give|ajoute|inclus|donne|mets)(?: me|[- ]moi)? (?:an?|some|one|two|un|une|des|quelques|deux|the|les)? ?(?:\w+ )?(?:examples?|exemples?|diagrams?|schemas?|edge cases|cas limites)$"),
        re!(r"^(?:show|display|montre|affiche)(?:[- ]moi| me)? (?:the|its|each|every|la|le|les|l'|un|une|an?) ?(?:\w+ )?(?:functions?|code|lines?|files?|steps?|formula|query|path|snippets?|source|fonctions?|lignes?|fichiers?|etapes?|formule|requete|chemin|extraits?|passages?)(?:$| (?:of|that|where|which|with|numbers?|and|used|qui|que|ou|avec|du|et)\b)"),
        re!(r"^(?:write|ecris)(?: it| ca| (?:your|the|ta|la) (?:answer|reponse))? (?:in|en) (?:english|french|francais|anglais|detail|bullet|plain|simple|one|two|une?|deux|trois)\b"),
        re!(r"^(?:(?:start|finish|end) with|commence par|termine par|finis par|focus on|limit (?:it|yourself|your answer) to|limite(?:-toi| ca)? a|mention|mentionne|precise|indique)\b"),
    ]
    .iter()
    .any(|rule| rule.is_match(&s))
}
/// Whether a sentence orders something, past the thanks, the yes or the no it
/// may open with.
fn orders(s: &str, asks: bool) -> bool {
    let shown = opens(s);
    if asking(s) && !shown {
        // "Explain it, then fix it" ends with an order. "Explain how to clone
        // it, then build it" and "why we parse and cache it" do not.
        let then = re!(r"^(.*?)(?:[,;] ?(?:and |et )?(?:then|puis|ensuite)|\b(?:and|et) (?:then|puis|ensuite)|\bpuis) (.+)$").captures(s).is_some_and(|m| {
            !re!(r"\b(?:how (?:to|do|can|would|should)|comment (?:on|je|tu|faire|\w+er)|when|if|once|after|quand|si|lorsque|apres)\b").is_match(&m[1])
                && order(&m[2], false)
        });
        let fix = re!(r"^(.*?)\b(?:(?:and|then) (?:fix|repair|correct|solve|resolve|patch) (?:it|this|that|them)|et (?:corrige|repare|regle)-(?:le|la|les))\b").captures(s).is_some_and(|m| {
            !re!(r"\b(?:how|when|if|who|they|we|comment|quand|si|lorsque|qui|ils?|elles?|on)\b").is_match(&m[1])
        });
        // "Where the total is shown, add the tax" asks nothing.
        let place = re!(r"^(?:where|ou|quel(?:le)?s? que) [^,]+, (.+)$")
            .captures(s)
            .is_some_and(|m| order(&m[1], false));
        return !asks && (then || fix || place);
    }
    let asks = asks && polite(s) == 0;
    // "Merci de corriger" is itself the request.
    let lead = re!(r"^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)|i(?:'ve| have)? (?:reviewed|checked|inspected)|merci(?: beaucoup| bien)?|thanks?(?: a lot| again)?|thank you|looks good|ca marche|oui|yes|ok|okay|d'accord|non?|perfect|parfait|great|super|nice|good|cool|bien|lgtm|top|nickel|genial|excellent|c'est (?:bon|bien|ok|parfait|top|super|nickel)|it works|i approve|je valide|j'approuve)\b")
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
/// The words of a review without a yes before them or thanks around them, which
/// take nothing back.
fn alone(text: &str) -> &str {
    re!(r"^(?:(?:oui|yes|ok|merci(?: beaucoup)?|thanks?(?: a lot)?|thank you)[,.! ]+)*(.*?)(?:[,.! ]+(?:merci(?: beaucoup| bien)?|thanks?(?: a lot| again)?|thank you))?[.! ]*$")
        .captures(text)
        .and_then(|found| found.get(1))
        .map_or(text, |m| m.as_str())
}
fn permission(text: &str) -> (V, V, bool) {
    let text = re!(r"^(oui|yes|ok), +").replace(text, "$1 ");
    let reviewed = re!(r"^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)(?: (?:le diff|les fichiers|les changements|la modification))?,? (?:et )?je (?:valide|confirme)|i(?:'ve| have)? (?:reviewed|checked|inspected)(?: (?:the )?(?:diff|files|changes|everything|it))?,? (?:and )?(?:i )?approved?)(?: (?:it|this|tout|everything|(?:the|this|le|la|ce|cette) (?:commit|delivery|livraison|changes?|diff)))?$").is_match(alone(&text));
    let mut agree = text.trim_end_matches(['.', '!', ' ']);
    if let Some(m) = re!(r"^(?:oui|yes|ok)[, ]+").find(agree) {
        let after = &agree[m.end()..];
        if re!(r"^(?:je valide|j'approuve|i approve|approve|publie|publish|valide|(?:je |i )?confirme?)")
            .is_match(after)
        {
            agree = after
        }
    }
    let approval=re!(r"^(?:oui|ok|d'accord|je valide|valide|j'approuve|approuve|yes|i approve|approve|approved|go ahead|confirme|je confirme|confirm|i confirm|confirmed)(?: (?:le|la|ce|cette|pour le|pour la|the|this|for the) (plan|livraison|commit|delivery|lancement|start))?$").captures(agree);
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
/// A thumb up or a smile says no more than the words beside it. Any other face
/// may be a doubt.
fn glad() -> &'static regex::Regex {
    re!(
        r"(?i)[👍👌👏🙌🙏💪🎉🚀✨💯🔥✅✔☑❤🙂😀😃😄😁😆😊😉😎🤗🤩😍🥳\x{1f3fb}-\x{1f3ff}]+|(?:^|\s)(?:[:;=]-?\)|:-?d|\^\^)(?:\s|$)"
    )
}
fn fold(text: &str) -> String {
    let folded = text
        .trim()
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase()
        .replace('’', "'")
        .replace('…', "...");
    // The thumb alone says to go on.
    let folded = match glad().replace_all(&folded, " ") {
        left if left.trim().is_empty() && folded.contains(['👍', '👌', '✅', '✔', '☑']) => {
            "vas-y".into()
        }
        left => left,
    };
    typed(re!(r"\s+").replace_all(folded.trim(), " ").into_owned())
}
/// "Dont", "jai", "cest": the apostrophes people leave out when they type fast.
fn typed(mut text: String) -> String {
    for (rule, whole) in [
        // French has a "dont" of its own.
        (
            re!(
                r"\bdont (run|start|launch|implement|execute|publish|change|edit|fix|touch|modify|do|commit|push|merge|code|write|make|add|remove|delete|keep|create|build|open|deploy|ship|stop|need|want|know|think|like|work|worry|forget)\b"
            ),
            "don't $1",
        ),
        (
            re!(r"\b(does|did|is|are|was|were|has|have|should|would|could|ca|wo)nt\b"),
            "${1}n't",
        ),
        (re!(r"\bj ?(ai|aimerais|approuve)\b"), "j'$1"),
        (
            re!(r"\bj ?(valide|vais|veux|voudrais|teste|regarde|relis|confirme|prefere)\b"),
            "je $1",
        ),
        (re!(r"\bc ?(est|etait)\b"), "c'$1"),
        (re!(r"\bvas ?y\b"), "vas-y"),
        (
            re!(r"\blets (go|do|start|run|launch|ship|merge|keep|try)\b"),
            "let's $1",
        ),
        (re!(r"\bouai\b"), "ouais"),
        (re!(r"\b(?:yess+|yea)\b"), "yes"),
        (re!(r"\b(?:oki|okey|okk+)\b"), "ok"),
        (re!(r"^(?:dac+|d ?accord)\b"), "d'accord"),
        (re!(r"\b(?:pls|plz)\b"), "please"),
        (re!(r"\bthx\b"), "thanks"),
        (
            re!(r"\bc (bon|ok|parfait|nickel|top|good|super|cool|pas)\b"),
            "c'est $1",
        ),
        // "Mets le en bleu", "vas y": the hyphen left out. "Mets le titre en
        // bleu" has an article there.
        (
            re!(
                r"\b((?:corrige|repare|ajoute|retire|enleve|supprime|efface|change|modifie|remplace|renomme|deplace|nettoie|simplifie|passe|garde|conserve|laisse|affiche|montre|cache|aligne|centre|lance|relance|pousse|fusionne|integre|livre|publie|deploie|envoie|annule|abandonne|oublie|jette|vire|arrange|traite|marque|teste|verifie|utilise|accepte|valide|termine|installe|active|desactive|commite?|merge|tague?|fai|refai|rend|prend|ecri|met|remet)[sz]?) (le|la|les|lui|leur)( (?:en|dans|sur|sous|aussi|a|au|aux|plutot|stp|svp|d'abord|ensuite|maintenant|puis|et|pour|comme|avec|sans|tels?|telles?|tout de suite|tranquille|une?|des|du|juste|ici|vite)\b|[.,;:!?)]|$)"
            ),
            "$1-$2$3",
        ),
        (
            re!(r"\b(vas|allez|ajoute[rz]?|insere[rz]?|remets?|mets?) y\b"),
            "$1-y",
        ),
        (re!(r"\bd ?(accord|abord)\b"), "d'$1"),
        (re!(r"\bs ?il (te|vous) plait\b"), "s'il $1 plait"),
        (re!(r"\bi(ve|m)\b"), "i'$1"),
        (
            re!(
                r"\bill (do|take|commit|check|review|test|try|look|wait|let|be|go|handle|see|read|think|merge|push|approve)\b"
            ),
            "i'll $1",
        ),
        (re!(r"\bthats\b"), "that's"),
        // "Oui, full autonomie", "fonce, je te fais confiance": said with a yes, it
        // adds no more to it than thanks do. "Retire toutes les permissions" is
        // work of its own.
        (
            re!(
                r"(^|[,.;!] ?|\b(?:oui|ouais|yes|yep|yeah|ok|okay|d'accord|sure|go|vas-y|allez-y|fonce|bon|allez|autonomie) )(?:(?:tu as|t'as|vous avez|je (?:te|vous) donne|you have|i give you) (?:toutes les (?:permissions|autorisations)|(?:all|full) permissions?|carte blanche|full autonomy)|carte blanche|full (?:autonomy|permissions?))( ?(?:$|[,.;!]))"
            ),
            "${1}merci$2",
        ),
        (
            re!(
                r"(^|[,.;!] ?|\b(?:oui|ouais|yes|yep|yeah|ok|okay|d'accord|sure|go|vas-y|allez-y|fonce|bon|allez|lance[rz]?(?:-l(?:e|a|es))?(?: tout)?) )(?:(?:en )?(?:(?:full|totale|pleine|toute) autonomie|autonomie (?:totale|complete))|(?:je (?:te|vous) fais|j'ai) confiance|i trust you|je (?:te|vous) laisse faire)( ?(?:$|[,.;!]|merci\b))"
            ),
            "${1}merci$2",
        ),
        // "Tu as mon accord", "feu vert": a yes, when nothing says what for.
        (
            re!(
                r"(^|[,.;!] ?|\b(?:oui|ouais|yes|yep|yeah|ok|okay|d'accord|sure|go|vas-y|allez-y|fonce|bon|allez) )(?:(?:tu as|t'as|vous avez|je (?:te|vous) donne) (?:mon (?:accord|aval|feu vert|go)|l'accord|le (?:feu vert|go))(?: d'office)?|feu vert)( ?(?:$|[,.;!]|pour (?:tou[ts]|ca|les \w+)\b))"
            ),
            "${1}oui$2",
        ),
        (
            re!(
                r"(^|[,.;!] ?|\b(?:oui|ouais|yes|yep|yeah|ok|okay|d'accord|sure|go|vas-y|allez-y|fonce|bon|allez) )(?:(?:you have|you've got|i give you) (?:my (?:approval|permission|blessing|ok|go|go-ahead)|the (?:green light|go-ahead))|green light)( ?(?:$|[,.;!]|(?:for|to) (?:all|both|everything|this|it)\b))"
            ),
            "${1}yes$2",
        ),
    ] {
        if rule.is_match(&text) {
            text = rule.replace_all(&text, whole).into_owned()
        }
    }
    text
}
/// The very words Relais asks for after a full review. "I checked and
/// approve" may answer something else the reply asked to check.
pub(crate) fn full_review(text: &str) -> bool {
    re!(r"^(?:j'ai (?:tout )?relu(?: (?:le diff|les fichiers|les changements|la modification))?,? (?:et )?je valide|i(?:'ve| have)? reviewed(?: (?:the )?(?:diff|files|changes|everything|it))?,? (?:and )?(?:i )?approved?)(?: (?:it|this|tout|everything|(?:the|this|le|la|ce|cette) (?:commit|delivery|livraison|changes?|diff)))?$").is_match(alone(&fold(text)))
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
            r"\b(?:without (?:editing|changing|modifying|touching)|(?:do not|don't) (?:change|edit|modify|touch)) (?:the |our |existing )*(?:tests?|specs?)\b"
        ),
        // "Any payment test" or "any test of the cart" leaves the others free.
        re!(
            r"\b(?:(?:without (?:editing|changing|modifying|touching)|(?:do not|don't) (?:change|edit|modify|touch)) any (?:of the |existing )*|(?:sans (?:modifier|changer|toucher)|ne (?:modifie|change|touche)) (?:a )?aucun (?:des )?)(?:tests?|specs?)(?: files?| existants?)?( ?(?:[.,;:!]|$))"
        ),
        // "Keep the tests green" asks for new ones as the work needs them.
        re!(
            r"\b(?:keep|leave) (?:the |our |existing )*(?:tests?|specs?) (?:files? )?(?:exactly )?(?:unchanged|untouched|intact|alone|frozen|read[- ]only|as (?:is|it is|they are))\b"
        ),
        re!(r"\b(?:tests?|specs?) (?:en lecture seule|inchanges?|read[- ]only|unchanged)\b"),
        re!(
            r"\b(?:tests?|specs?)\b(?: existants?| unitaires?| actuels?| en place)?[, ]+(?:sans (?:les |y )(?:modifier|changer|toucher)|without (?:editing|changing|modifying|touching) them)\b"
        ),
    ] {
        request = rule.replace_all(&request, " ${1}").into_owned()
    }
    request
}
/// Whether they ask for work on the tests themselves: then no rule can keep
/// every test file as it is.
fn tests_wanted(text: &str) -> bool {
    clauses(text).any(|clause| {
        re!(r"^(?:(?:also|aussi|now|maintenant)\b[ ,]*)*(?:add|write|create|include|extend|update|fix|repair|rename|adapt|adjust|complete|remove|delete|(?:r?ajoute|cree|corrige|repare|complete|renomme|adapte|supprime)[rsz]?|ecris|ecrire|(?:mets?|mettre) a jour)\b(?: [\w'-]+){0,4} (?:tests?|specs?)\b").is_match(&clause[polite(clause)..])
    })
}
/// "In a new ticket", "crée un ticket": this work is not the one on the table.
fn apart(s: &str) -> bool {
    re!(r"\b(?:an?|new|separate|une?|nouveau|nouvel(?:le)?) (?:(?:new|separate|other|nouveau|nouvelle|autre) )?(?:tickets?|issues?|taches?)\b").is_match(s)
}
/// An approval Relais already accepts, then something more to do. Whatever may
/// bear on what is approved, "it" to begin with, makes it a correction instead.
fn approved_and_more(text: &str) -> V {
    let mut found = V::Null;
    for m in re!(r"[,.;:!]+|\s(?:and|et|also|then|now|aussi|puis|maintenant|ensuite|but|mais)\b")
        .find_iter(text)
        .take(6)
    {
        // "Yes perfect, now…": the praise adds nothing to the yes.
        let head = &text[..m.start()];
        let head = re!(r"^((?:oui|yes|ok|d'accord|je valide|j'approuve|i approve)\b.*?)(?:[,.! ]+(?:merci(?: beaucoup)?|thanks?(?: a lot)?|thank you|looks? (?:good|great)(?: to me)?|lgtm|perfect|parfait|great|super|nice|good|cool|nickel|top|all good|c'est (?:bon|parfait|nickel|ok)(?: pour moi)?|that's (?:good|fine|great|perfect)|it works|(?:ca )?marche(?: bien)?|please|stp|svp|pour moi))+$").captures(head).and_then(|m| m.get(1)).map_or(head, |m| m.as_str());
        let (decision, target, reviewed) = permission(head);
        if decision.is_null() {
            continue;
        }
        let rest = text[m.start()..].trim_start_matches([',', '.', ';', ':', '!', ' ']);
        let more = sentences(rest);
        let Some((next, asks)) = more.first() else {
            continue;
        };
        let added = re!(r"^(?:and|et|also|aussi|now|maintenant|next|then|puis|ensuite|after that|apres ca|en plus|par ailleurs)\b|\b(?:too|as well|also|aussi|egalement|en plus)\b").is_match(next);
        // They have not made up their mind, or speak of what becomes of the
        // commit: this is no yes to it yet.
        let after = re!(r"^(?:(?:and|et) )?(?:after that|apres ca)\b").replace(rest, "");
        let unsettled = me(rest)
            || fate(&after)
            || clauses(rest).any(drops)
            || re!(r"\b(?:no|not|pas|sans|without|jamais|aucun\w*|still|yet|encore|after|later|apres|plus tard|demain|tomorrow|approv\w*|approuv\w*|valid(?:e|es|er|erai|ons|ez)|review\w*|reli(?:s|re|rai|sons)|relu|relecture|read|reading|look|looking|see|regard\w*|verra|together|ensemble|squash\w*|(?:show|present|ask|tell)(?: \w+){0,2} again|come back|remontre\w*|redemande\w*|represente\w*)\b").is_match(&after)
            // "And it's perfect": good once this is done too.
            || re!(r"\b(?:c'est|ce sera|ce serait|ca|cela|on est|tout est|le reste|the rest|sinon|otherwise|presque|almost|good to go|all (?:good|set)|go ahead|vas-y|allez-y|y aller)\b|(?:^|[.,;:!] ?|\b(?:and|et|then|puis|alors|so|donc|ensuite) )(?:good|fine|ok|okay|ready|done|perfect|great|bon|bons|parfait|pret)(?:$| ?[.,;!]| (?:to|for|by|with|pour|comme)\b)").is_match(rest);
        // It takes back, finishes or speaks of what was just done.
        let touches = re!(r"^(?:(?:and|et|also|then|now|so|next|puis|ensuite|maintenant|aussi)\b[ ,]*)*(?:revert|undo|redo|restore|start (?:over|again)|do over|try again|drop|discard|remove|delete|keep|simplify|clean|finish|(?:recommence|refais|annule|restaure|remets|retire|enleve|vire|supprime|garde|simplifie|nettoie|finis|termine)[rz]?)\b").is_match(next)
            || re!(r"\byou (?:left|added|created|did|made|wrote|put|removed|changed|forgot|missed)\b|\b(?:your|tes|ton|ta|tu (?:as|viens)|t'as|que tu)\b|\b(?:the|this|le|la|l') ?(?:new|nouveau|nouvel|nouvelle)\b|\b(?:typos?|coquilles?|fautes?)\b").is_match(rest)
            // Not finished, taken back in part, or put aside.
            || re!(r"\b(?:old|previous|former|ancien(?:ne)?s?|remaining|restant\w*|echou\w*|revue|de cote|en attente|on hold|(?:on|en|une|a) (?:break|pause)|(?:tester|tested|checked|essayer|voir) (?:par|by))\b").is_match(rest);
        // Each part is an order of its own, or goes with one. "And let's go",
        // "et on y va": good once this is done too.
        let loose = clauses(rest).any(|clause| {
            !clause.is_empty()
                && !order(clause, false)
                && (re!(r"^on (?:y|en|est|va|peut|s')|^en fait\b|\b(?:is|are|was|were|has|had|shows?|looks?|seems?|stays?|says?|est|sont|etait|etaient|affiche|reste|semble|dit|ont)\b|^(?:l[ea] |l')\S+ a\b|(?:\S+ ){5}").is_match(clause)
                    || !re!(r"^(?:also|too|as well|next|please|aussi|ensuite|egalement|en plus|par ailleurs|after that|apres ca|stp|svp)$|^(?:(?:for|with|in|on|at|to|from|by|like|as|under|over|near|of|the|an?|pour|avec|dans|sur|sous|par|en|de|des|du|aux?|comme|les?|la|une?) |[dl]')\S").is_match(clause))
        });
        let bound = unsettled
            || touches
            || loose
            || refusal(rest)
            || more.iter().any(|p| faulty(p.0))
            || re!(r"\b(?:same|meme|include[ds]?|inclus?|here|there|ici|dedans|dessus|dessous|son|sa|ses|leurs?|their)\b|\bla(?: ?[.,;!]|$)|\b(?:the|this|ce|cet|cette|le|la) (?:commit|diff|change|changement|livraison|delivery)\b|\b(?:(?:in|into|to|with|on|dans|avec|a|sur) (?:the|this|your|ce|cette|le|la|ton)|au|du) (?:same |current |meme )?(?:ticket|task|job|branch|tache|branche)\b").is_match(rest)
            || re!(r"\b(?:but|except|unless|wait|hold|instead|rather|however|(?:and|but|et) first|before|until|once|only if|provided|though|only|don't|do not|never|make sure|ensure|check|verify|mais|sauf|attends|attendez|plutot|cependant|toutefois|par contre|en revanche|seulement|d'abord|avant|jusqu'a|tant que|une fois|a condition|ne|assure-toi|verifie)\b|\bn'|\bfirst(?: ?[.,;!]|$)|\b(?:it|its|this|that|these|them|those|cet?|cette|ces|celles?|celui|ceux)\b|-(?:le|la|les|lui|leur|y|en)\b|\b(?:and|et|then|puis|now|maintenant|also|aussi) (?:merge|integrate|commit|push|publish|deploy|land|integre|fusionne|pousse|publie|deploie)\b").is_match(&after);
        found = if added && !bound && orders(next, *asks) {
            json!({"decision":decision,"approvalFor":target,"reviewed":reviewed}).compact()
        } else {
            V::Null
        }
    }
    found
}
/// "Do it later" puts the work off. "Save it for later" speaks of the product.
fn put_off(s: &str) -> bool {
    re!(r"\b(?:later(?: on)?|tomorrow|tonight|another time|next (?:time|week|month)|not (?:now|yet|today)|some day|in a (?:bit|while|minute|moment)|plus tard|demain|ce soir|une autre fois|la prochaine fois|la semaine prochaine|pas (?:maintenant|encore|aujourd'hui)|tout a l'heure)(?:,? (?:please|thanks|maybe|perhaps|though|then|instead|stp|svp|merci|peut-etre|plutot|alors))*(?:$|[,;:(])").is_match(s)
        && !re!(r"(?:^| )(?:for|to|until|till|from|as|the|a|pour|de|jusqu'a|en|le|la|un) (?:later|tomorrow|tonight|plus tard|demain|ce soir)\b|\bcommit\w* pas (?:encore|maintenant|aujourd'hui)\b").is_match(s)
        || re!(r"(?:^|[,;:] ?|\b(?:but|and|then|or|mais|et|puis|ou|yes|no|ok|oui|non) )(?:please |maybe |peut-etre )?(?:wait|hold (?:on|off)|attends|attendez)(?:$| (?:for|until|till|a|before|please|my|the|que|un|une|avant|jusqu'a|demain|mon|ma|le|la|les|encore|stp|svp)\b)").is_match(s)
}
/// "Keep it as is", "drop it": nothing more is wanted.
fn enough(s: &str) -> bool {
    re!(r"^(?:(?:non?|oui|yes|ok|okay|d'accord|great|good|fine|perfect|parfait|super|merci|thanks|please|stp)[, ]+)*(?:(?:keep|leave|garde[rz]?|conserve[rz]?|laisse[rz]?)(?: (?:this version|that version|the current (?:one|version)|cette version|la version actuelle|it|that|this|them|things|everything|all|tout|ca|cela)|-(?:le|la|les))?(?: (?:alone|be|as (?:is|it is|they are|it was|before)|the way (?:it is|they are)|like (?:that|this)|unchanged|tranquille|tel(?:le)?s? quel(?:le)?s?|comme (?:ca|cela|c'est|avant|il est|elle est)|en l'etat|tomber))*|(?:drop|forget|skip|cancel|scrap|abandon) (?:it|that|this|about it|the idea|everything)|(?:annule|abandonne|oublie)[rz]?(?:-(?:le|la|les))?(?: (?:tout|ca|cela))?|never ?mind)$").is_match(s)
}
/// "Keep it", "leave it as is": what is there stays.
fn holds(s: &str) -> bool {
    re!(r"\b(?:keep|leave|garde[rz]?|conserve[rz]?|laisse[rz]?)\b").is_match(s)
        && !s.contains("tomber")
}
/// A message that only gives the work up, for now or for good. "Leave it" may
/// answer a detail, and "B for now, the rest later" does.
fn quits(parts: &[(&str, bool)]) -> bool {
    // "Laisse, je m'en occupe" gives it up twice, or once and politely.
    let left = parts
        .iter()
        .flat_map(|(s, _)| re!(r"[,;]+| (?:and|et|then|puis) ").split(s))
        .map(|s| re!(r"^(?:(?:oui|ouais|non?|yes|yeah|ok|okay|d'accord|merci(?: beaucoup)?|thank you|thanks?(?: a lot)?|actually|en fait|finalement|bon|well|hmm+|please|stp|svp)\b[, -]*)+").replace(s.trim(), ""))
        .filter(|s| !re!(r"^(?:(?:laisse[rz]?|leave (?:it|that))?)$").is_match(s))
        .collect::<Vec<_>>();
    !left.is_empty()
        && left.iter().all(|s| {
            re!(r"^(?:(?:just |maybe |peut-etre |let's |on |we'll |i'll |tu |you can )?(?:(?:drop|forget|cancel|scrap|abandon) (?:it|that|this|about it|about that|the idea|everything|all of it)|(?:annule|abandonne|oublie|laisse)[rsz]?(?:-(?:le|la|les))?(?: tomber)?(?: (?:tout|ca|cela))?|never ?mind|(?:(?:do|see|look at|get back to|come back to|fais|fera|faire|verra|voir|voit|regarde|regardera) (?:it |that |this |ca |cela |to it |to that )?)?(?:later(?: on)?|tomorrow|tonight|another time|some other time|next (?:time|week)|not (?:now|yet|today)|plus tard|demain|ce soir|une autre fois|la prochaine fois|la semaine prochaine|pas (?:maintenant|encore|aujourd'hui|tout de suite)|tout a l'heure))|(?:i'll|i will|i can|let me|i'm going to) (?:do|fix|handle|change|see to|take care of|deal with) (?:it|that|this|them)(?: (?:myself|later|then|instead))?|(?:myself|moi-meme)|je (?:(?:le|la|les) (?:fais|ferai|corrige|change)|(?:vais|peux) (?:le|la|les) (?:faire|corriger|changer)|m'en (?:occupe|charge|occuperai|chargerai)|(?:vais|peux) m'en (?:occuper|charger)|(?:ferai|fais) (?:ca|cela))(?: (?:moi-meme|plus tard|alors|du coup))?)(?:,? (?:then|thanks|for now|please|alors|merci|pour l'instant|stp|svp|instead|plutot))?$").is_match(s)
                // "Laisse ça" keeps something as it is.
                && !re!(r"^(?:\w+ )?laisse[rsz]?(?:-(?:le|la|les))?(?: (?:tout|ca|cela))?$").is_match(s)
        })
}
/// Whether a message with a verb of its own still answers the last reply:
/// "round up" after "should it round up or down?", or "fix it". With other
/// words, it is another job.
pub(crate) fn echoes(text: &str, proposal: &str) -> bool {
    let said = fold(&own_words(text));
    if re!(r"\b(?:(?:as|like|what|the one) you (?:say|said|suggest|propose|describe|offer|recommend)\w*|your (?:suggestion|proposal|plan|idea|option|recommendation|first|second)\w*|(?:comme|ce que|celle que|celui que) tu (?:dis|proposes?|suggeres?|decris|conseilles?|recommandes?|as (?:dit|propose|suggere|decrit))|t(?:a|on|es) (?:proposition|suggestion|plan|idee|recommandation)s?|(?:option|choice|choix|solution|version|variante?) (?:\d|[a-f]|one|two|un|deux))\b").is_match(&said) {
        return true;
    }
    // "Use `toFixed`" names what the question had in code.
    let own = words(&match text.contains('`') && !text.contains("```") {
        true => fold(&text.replace('`', " ")),
        false => said.clone(),
    });
    let theirs = words(&fold(proposal));
    // "Fix it", "corrige-les", "do both": what they mean is in that reply.
    if own.len() <= 1 && takes(text) || own.len() <= 6 && own.iter().all(|w| theirs.contains(w)) {
        return true;
    }
    // "Make it blue" after "what color should it be?": only they know the word.
    let last = proposal.trim().lines().next_back().map(fold);
    last.is_some_and(|last| {
        let last = last.trim_end_matches([' ', '*', '_', ')']);
        let open = re!(r"(?:^|[.!:;,(] ?|\b(?:and|et|so|but|mais|alors|to|a|de|in|en|for|pour) )(?:what|which|where|how|when|who|quel(?:le)?s?|ou|comment|combien|quand|qui|que|qu'\w+)\b.*\?$");
        open.is_match(last)
            && own.len() <= 8
            && !re!(r"\b(?:also|another|new|too|as well|aussi|autre|nouve\w+|egalement)\b").is_match(&said)
            && (re!(r"\b(?:it|this|that|them|ca|cela)\b|\b[a-z]+-(?:le|la|les)\b").is_match(&said)
                || own.iter().any(|word| words(last).contains(word)))
    })
}
/// The words that tell what a short message is about.
fn words(text: &str) -> Vec<String> {
    re!(r"[^\p{L}\p{N}./_]+")
        .split(text)
        .map(|word| word.trim_matches(['.', '/']))
        .filter(|word| !word.is_empty() && !re!(r"^(?:the|an?|it|that|this|these|them|both|one|also|too|now|yes|no|to|of|in|on|for|with|use|take|go|pick|choose|do|make|put|set|keep|please|and|then|just|only|le|la|les|l|deux|un|une|des|du|de|ca|cela|utilise|prends|choisis|fais|mets|garde|avec|pour|dans|sur|et|aussi|maintenant|oui|non|juste|seulement|stp|svp)$").is_match(word))
        .map(str::to_owned)
        .collect()
}
/// "Update it", "do both", "mets-le à jour aussi": all that the reply proposed.
pub(crate) fn takes(text: &str) -> bool {
    re!(r"\b(?:it|that|this|them|these|both|le|la|les|deux|ca|cela)(?: (?:a jour|aussi|too|as well|also|then|alors|now|please|stp|svp))*[ .!]*$").is_match(&fold(&own_words(text)))
}
/// "Drop it" after "should I keep it or drop it?", "tomorrow" after "today or
/// tomorrow?": it chooses what the reply asked, and gives nothing up.
pub(crate) fn chooses(text: &str, proposal: &str) -> bool {
    let (own, theirs) = (words(&fold(&own_words(text))), words(&fold(proposal)));
    !own.is_empty() && own.iter().all(|word| theirs.contains(word))
}
/// "Yes, the code" after "should I update the test or the code?" accepts a part
/// of it, "yes, go ahead" and "yes, update it" the whole.
pub(crate) fn whole(text: &str, proposal: &str) -> bool {
    let (own, theirs) = (words(&fold(&own_words(text))), words(&fold(proposal)));
    takes(text) || !own.iter().any(|word| theirs.contains(word))
}
/// Whether a yes to these words leaves the tests free to change: one of them
/// offers to change the tests. "The tests still pass" does not.
pub(crate) fn frees_tests(proposal: &str) -> bool {
    proposal.lines().map(fold).any(|line| {
        re!(r"[.!?]+(?:\s|$)|[;:,()]").split(&line).any(|part| {
            let mut changes = false;
            !re!(r"\b(?:not|no|never|without|leave|keep|unchanged|untouched|expects?|pass(?:es)?|green|pas|ne|sans|aucune?|laisse\w*|garde\w*|passe(?:nt|r)?)\b|n't\b|\bn'").is_match(part)
                && re!(r"\b(?:and|et|then|puis)\b").split(part).any(|piece| {
                    // "Shall I fix cart.js and the test?" goes on with its verb.
                    let verb = re!(r"\b(?:add|write|create|update|change|edit|modify|touch|adapt|adjust|fix|correct|rename|remove|delete|replace|rewrite|(?:ajoute|cree|modifie|change|touche|adapte|corrige|renomme|supprime|remplace)r?|ecrire|(?:mettre|mets|mette) a jour)\b(.*)").captures(piece);
                    let Some(verb) = verb else {
                        return changes && re!(r"^ ?(?:(?:the|its|our|that|this|an?|old|existing|matching|related|le|la|les|son|sa|ses|une?|ancien|vieux) )*(?:tests?|specs?)\b").is_match(piece);
                    };
                    changes = true;
                    re!(r"^(?: [\w'-]+){0,4} (?:tests?|specs?)\b").is_match(&verb[1])
                })
        })
    })
}
/// Whether they ask for another name of the commit: they speak of it, or give
/// the very title. What they say of the work names nothing.
pub(crate) fn names_commit(text: &str, title: &str) -> bool {
    let (said, title) = (fold(text), fold(title));
    !title.is_empty() && said.contains(&title)
        || said.contains("commit")
            && re!(r"\b(?:titles?|titres?|messages?|names?|noms?|naming|wording|libelle|intitule|(?:re)?name[ds]?|renaming|(?:re)?nomme\w*|call(?:ed)?|appelle\w*|appeler)\b").is_match(&said)
        || re!(r"^(?:(?:no|non|yes|oui|ok)[,. ]+)?(?:please )?(?:rename|name|call|title|renomme|nomme|appelle|intitule)(?: |-)(?:it|that|this|le|la)\b").is_match(&said)
}
/// They see to it, or think about it, themselves. "I'll take the second one"
/// chooses.
fn their_turn(s: &str) -> bool {
    let s = re!(r"\b(?:i'll|i will|je vais) (?:take|go with|go for|pick|choose|have|prendre|choisir|partir sur)\b").replace_all(s, "");
    re!(r"\b(?:i'll|i will|i'm going|let me|myself|think|more time|(?:i'm|i am) (?:looking|testing|reading|checking|reviewing)|moi-meme|je vais|je m'en|je le fais|je m'y|je (?:regarde|teste|relis|verifie|lis)|laisse-moi|reflechi\w*|plus de temps)\b").is_match(&s)
}
/// "Great start" praises what was done, and has nothing begin.
fn praised(text: &str) -> std::borrow::Cow<'_, str> {
    re!(r"\b(great|nice|good|super|cool|perfect|excellent|solid|strong) (?:start|launch|run|work|job)\b( (?:it|them|that|this|the|now)\b)?")
        .replace_all(text, |m: &regex::Captures| {
            let kept = if m.get(2).is_some() { 0 } else { 1 };
            m[kept].to_owned()
        })
}
/// It stops on what calls for more: "yes, and", "ok et maintenant", "ok, well",
/// "oui...". An order is whole, whatever comes after it.
fn unended(text: &str) -> bool {
    re!(r"\b(?:and|et|so|donc|but|mais|puis|or|ou)(?: (?:now|maintenant|then|alors|after(?: that)?|apres|next|ensuite|what|quoi))*[ .,!]*$|(?:,|^(?:oui|ouais|yes|yep|yeah|ok|okay|sure|d'accord)) (?:well|bon|ben|bah|h+m+|euh|uh|um|let's)[ .,!]*$").is_match(text)
        || re!(r"\.\.[ .!]*$").is_match(text) && !goes(text.trim_end_matches(['.', '!', ' ']))
}
/// "Thanks, go ahead" agrees as "go ahead" does.
fn past_thanks(text: &str) -> std::borrow::Cow<'_, str> {
    re!(r"^(?:(?:merci(?: beaucoup)?|thank you|thanks?(?: a lot)?|looks good|makes sense|lgtm|perfect|parfait|great|super|nice|good|cool|genial|awesome|excellent|top)[,.!; ]+)+").replace(text, "")
}
/// "Yes, do it" says no more than yes.
fn merely(text: &str) -> bool {
    re!(r"(?x)^(?:(?:oui|yes|ok|d'accord|please|stp|go\ ahead|go\ on|go\ for\ it|vas-y|allez-y|proceed|continue|poursuis
        |let's|(?:you|we)\ can|(?:tu\ peux|vous\ pouvez|on\ (?:peut|va))(?:\ (?:le|la|les|y))?
        |faire|aller|lancer|implementer|integrer|fusionner|merger|pousser|publier|livrer|envoyer|garder|laisser|accepter
        |terminer|finir|appliquer|prendre|valider
        |(?:do|implement|start|run|merge|integrate|ship|land|commit|push|publish|deploy|release|send|keep|accept
          |finish|complete|finali[sz]e|apply|use|include|take|save|validate)(?:\ (?:it|this|that))?(?:\ (?:as\ is|like\ that))?
        |(?:fais|implemente|lance|integre|fusionne|pousse|publie|livre|envoie|garde|laisse|accepte|termine|finis|applique
          |prends|valide)(?:-(?:le|la|les))?(?:\ (?:ca|cela|comme\ ca|tel\ quel))?)(?:[,.!;\ ]+|$))+$").is_match(&past_thanks(text))
}
/// A short order that only says to go on with what was just proposed.
fn goes(text: &str) -> bool {
    re!(r"(?x)^(?:(?:oui|yes|yeah|yep|ok|okay|sure|d'accord|c'est\ (?:bon|ok|parfait)|sounds\ good|please|stp|svp|alors|then|et|and|so
            |let's|(?:you|we)\ can|(?:tu\ peux|vous\ pouvez|on\ peut)(?:\ (?:le|la|les|y))?)[,.!;\ ]+)*(?:go\ )*
        (?:do\ (?:it|that|this|so|them)|please\ do|go(?:\ (?:ahead|on|for\ it)|\ (?:with|pour)\ (?:it|that|this|ca))?|proceed|(?:start|launch|run|begin|implement)(?:\ (?:it|that|this|them|now))?
        |vas-y|allez-y|allons-y|fonce[rz]?|on\ y\ va|on\ (?:le\ )?fait(?:\ (?:ca|comme\ ca))?|go|faire|aller|lancer|demarrer|commencer|implementer|fai(?:s|t|tes)(?:-(?:le|les)|\ (?:ca|les?|comme\ ca))|lance[sz]?(?:[-\ ](?:le|la|les)|\ (?:ca|tout))?|(?:demarre|commence|implemente)[rz]?(?:[-\ ](?:le|la|les))?|c'est\ parti)
        (?:[,\ ]+(?:now|please|then|thanks|stp|svp|alors|maintenant|merci|tout\ de\ suite|en\ parallele|in\ parallel|ensemble|together|at\ once))*[.!\ ]*$").is_match(&past_thanks(text))
}
/// The whole message agrees: "lgtm", "oui vas-y", "looks good", "yes, merge it
/// into main". Thanks alone say nothing of it.
fn welcomes(text: &str) -> bool {
    let thanks = re!(r"\b(?:thank you|thanks?(?: a lot| again)?|merci(?: beaucoup| bien)?|please|stp|svp|s'il (?:te|vous) plait|now|maintenant|alors|then|aussi|also|and|et)\b|[,.!;]").replace_all(text, " ");
    let text = thanks.trim();
    !text.is_empty() && re!(r"(?x)^(?:(?:
        oui|ouais|yes|yep|yeah|yup|ok|okay|d'accord|pour\ moi|for\ me|sure|absolutely|definitely|carrement|tout\ a\ fait
        |of\ course|certainly|bien\ (?:sur|entendu)|absolument|certainement|evidemment|volontiers|avec\ plaisir
        |alright|all\ right|bah|ben|bon|ah|oh|well
        |(?:(?:you're|we're|you\ are|we\ are)\ )?good\ to\ go|(?:good|fine|ok|okay|great)\ (?:with|by)\ me
        |no\ (?:problem|worries)|(?:pas\ de|aucun)\ (?:souci|probleme)s?
        |(?:good|great)\ (?:idea|call|plan)|(?:bonne|excellente)\ idee|(?:tres\ )?bien|excellent
        |let's|(?:you|we)\ can|(?:tu\ peux|vous\ pouvez|on\ (?:peut|va))(?:\ (?:le|la|les|y))?
        |faire|aller|integrer|fusionner|merger|pousser|livrer|deployer|accepter|valider|commiter
        |(?:(?:it|this|that)\ )?works\ for\ me|(?:ca\ )?marche\ pour\ moi
        |(?:c'est|tout\ est)\ (?:tout\ |vraiment\ |tres\ )?(?:bon|bien|ok|parfait|nickel|top|super|cool|good|valide|impeccable)(?:\ pour\ moi)?
        |(?:it's|that's|all|it\ is|that\ is)\ (?:all\ )?(?:good|fine|great|perfect|ok|okay)(?:\ (?:to\ go|for\ me|with\ me|to\ me))?
        |parfait|perfect|nickel|impec(?:cable)?|top|super|cool|nice|great|good|fine|lgtm|sgtm
        |(?:(?:it|this|that|everything)\ )?(?:looks?|sounds?)\ (?:good|great|fine|ok|perfect)(?:\ to\ me)?
        |(?:ca|tout)\ (?:me\ va|marche|roule|me\ convient)
        |(?:je\ |j'|i\ )?(?:valide|approuve|approve[sd]?|confirme?|accepte?|agreed?)(?:\ (?:it|this|that|tout|everything|all|ca|(?:les?|la|the|ce|cette|these|your|tes)\ (?:changes?|changements?|modifications?|commit|delivery|livraison|work|travail|ticket|diff)))?
        |(?:i(?:'ve|\ have)?\ (?:reviewed|checked|inspected)|j'ai\ (?:tout\ )?(?:relu|verifie|examine|inspecte))(?:\ (?:(?:the|les?|la)\ )?(?:diff|files|changes|everything|it|tout|fichiers|changements|modification|commit))?
        |(?:je\ suis|i'm|i\ am)\ (?:ok|d'accord|good|fine|happy)(?:\ (?:with|avec)\ (?:it|this|that|ca))?
        |go(?:\ (?:ahead|on|for\ it))?|vas-y|allez-y|allez|on\ y\ va|c'est\ parti|proceed|do\ it|fais-le|fais\ ca
        |(?:ship|merge|land|integrate|deliver|accept|commit|push|deploy|publish|release)(?:\ (?:it|this|that|them|everything|le\ ticket|the\ (?:changes?|commit|delivery|work|ticket)))?(?:\ (?:in|on)?to\ (?:main|master|prod\w*))?
        |(?:livre|integre|fusionne|pousse|merge|deploie|envoie|accepte|commite?)(?:-(?:le|la|les)|\ (?:ca|tout|le\ (?:commit|ticket)|la\ livraison|les\ changements))?(?:\ (?:sur|dans)\ (?:main|master|(?:la\ )?prod\w*))?
        |no\ (?:more\ |other\ |further\ )?(?:changes?|edits?|comments?|remarks?)(?:\ (?:needed|required|necessary|from\ me|for\ me|at\ all))?
        |nothing\ (?:else\ )?to\ (?:change|add|fix|say)|rien\ (?:d'autre\ )?a\ (?:changer|ajouter|redire|corriger|dire|signaler)
        |(?:pas\ de|aucune?)\ (?:changements?|modifications?|remarques?)
        |as\ is|tel\ quel|comme\ ca|like\ that
        )(?:\ +|$))+$").is_match(text)
}
/// "LGTM", "ship it", "oui, vas-y": an approval in everyday words. Praise may be
/// for the work alone, "do it" for what the reply proposed, and "push it" asks
/// for more than the local commit.
fn grants(text: &str) -> bool {
    let past = re!(
        r"\b(?:push|pousse[rz]?|deploy|deploie|deployer|envoie|publish|release|main|master|prod\w*)\b|\b(?:also|aussi)[ .,!]*$"
    );
    // "Ok then" goes on to something else, as "ok, and" does.
    let more = re!(
        r"^(?:(?:oui|ouais|yes|yep|yeah|ok|okay|d'accord|sure|alright|bon|ben|bah)[ ,.!]+)+(?:then|alors)[ .,!]*$"
    );
    if !welcomes(text) || past.is_match(text) || more.is_match(text) || unended(text) {
        return false;
    }
    let text = &re!(r"\b(?:no (?:problem|worries)|(?:pas de|aucun) (?:souci|probleme)s?)\b")
        .replace_all(text, " ");
    // "Yeah, I'm good" may decline, and "ok, no more changes" asks to stop.
    let yes = re!(r"^(?:(?:bah|ben|bon|well),? )?(?:oui|ouais|yes|yep|yeah|yup|ok|okay|alright|all right|d'accord|sure|of course|certainly|absolutely|definitely|bien (?:sur|entendu)|absolument|certainement|carrement|tout a fait|volontiers)\b").is_match(text)
        && !re!(r"\b(?:no|nothing|rien|pas de|aucune?|as is|tel quel|comme ca|like that|i(?:'m| am) (?:good|fine))\b").is_match(text);
    yes || re!(r"\b(?:[ls]gtm|sounds (?:good|great|fine|ok|perfect)|me va|me convient|good to go|agreed?|je valide|j'approuve|approved?|go ahead|vas-y|allez-y|ship|merge|land|integrate|deliver|accepte?|commit (?:it|this|that)|commite|livre|integre|fusionne)\b|\S (?:(?:to|for|with|by) me|pour moi)\b|\bpour moi \S").is_match(text)
}
/// What a message says of how many jobs it speaks.
struct Scope {
    /// The message without those words.
    rest: String,
    /// That number, or 0.
    count: i64,
    /// "All", without a number.
    all: bool,
    /// It names the tickets, or "everything" to do.
    named: bool,
    /// It names the plan.
    plan: bool,
}
/// "Oui à tout", "yes to all three", "je valide le ticket".
fn scoped(text: &str) -> Scope {
    let (mut counts, mut all, mut named, mut plan) = (BTreeSet::new(), false, false, false);
    let rest = re!(r"(?x)\b(?:(?:pour|a|de|sur|avec|to|for|of|on|with)\ )?
        (?:(?P<all>le\ tout|toute\ la\ liste|tout|tous|toutes|all|everything)(?:\ (?:ca|cela|that|this))?(?:\ (?:les|ces|the|these|those))?
            (?:\ (?P<n>deux|trois|quatre|cinq|six|sept|huit|neuf|dix|two|three|four|five|seven|eight|nine|ten|\d{1,2}))?
        |(?:les|ces|aux|des|the|these|those)(?:
            \ (?P<m>deux|trois|quatre|cinq|six|sept|huit|neuf|dix|two|three|four|five|seven|eight|nine|ten|\d{1,2})
            |\ (?:tickets|taches|tasks|jobs|agents|travaux|lancements|points))
        |(?P<one>(?:le|la|ce|cet|cette|the|this|that)\ (?:ticket|tache|task|job|agent)|l'agent|(?:celui|celle)[-\ ]la|(?:this|that)\ one)
        |(?P<plan>(?:le|ce|the|this|that|your)\ plan)
        |(?P<both>both))
        (?:\ (?:tickets|taches|tasks|jobs|agents|travaux|lancements|points))?(?:\ of\ (?:it|them|these|those|this|that))?\b")
        .replace_all(text, |m: &regex::Captures| {
            let words = &m[0];
            let found = m.get(0).map_or(0..0, |found| found.range());
            let before = text[..found.start].trim_end_matches([',', ' ']);
            let word = ["n", "m", "both"].iter().find_map(|k| m.name(k));
            if m.name("plan").is_some() {
                plan = true;
                return " ".into();
            }
            let count = match m.name("one") {
                Some(_) => Some(1),
                None => word.map(|word| number(word.as_str())),
            };
            // "Merci pour tout" approves nothing, "fais des tickets" wants other
            // ones than those proposed, "tout est bon" and "all good" say how it
            // is, "go to the ticket" opens it, and "ok, à tout !" says goodbye.
            if words == "a tout" && text[..found.start].trim_end().ends_with([',', '.', '!', ';']) && !re!(r"^(?:oui|ouais|yes|yep)\b").is_match(text)
                || re!(r"\b(?:merci(?: beaucoup| bien| encore| d'avance)?|thank you(?: so much| very much)?|thanks?(?: a lot| again| so much)?)$").is_match(before)
                || count.is_none() && words.starts_with("des ") && !re!(r"\b(?:lancement|demarrage|depart|start)$").is_match(before)
                || count.is_none() && re!(r"^ (?:est|sont|va|vont|me|marche|roule|passe|fonctionne|lance|demarre|fini|termine|is|are|looks?|works?|good|fine|great|ok|okay|perfect|right|set|done|clear)\b").is_match(&text[found.end..])
                || words.starts_with("to ") && re!(r"\bgo$").is_match(before)
            {
                return words.to_owned();
            }
            named |= re!(r"\b(?:tickets?|taches?|tasks?|jobs?|agents?|travaux)$").is_match(words)
                || m.name("all").is_some() && re!(r"\b(?:do(?: it)?|fais|faire)$").is_match(before);
            match count {
                Some(count) => {
                    counts.insert(count);
                }
                None => all |= m.name("all").is_some(),
            }
            " ".into()
        })
        .trim()
        .to_owned();
    // Two numbers in one message fit nothing.
    let count = match counts.len() {
        0 => 0,
        1 => counts.pop_first().unwrap_or_default(),
        _ => -1,
    };
    let all = all && count == 0;
    Scope {
        rest,
        count,
        all,
        named,
        plan,
    }
}
fn number(word: &str) -> i64 {
    match word {
        "deux" | "two" | "both" => 2,
        "trois" | "three" => 3,
        "quatre" | "four" => 4,
        "cinq" | "five" => 5,
        "six" => 6,
        "sept" | "seven" => 7,
        "huit" | "eight" => 8,
        "neuf" | "nine" => 9,
        "dix" | "ten" => 10,
        _ => word.parse().unwrap_or(-1),
    }
}
/// Words that say yes to whatever was proposed, or that only go with a yes. What
/// tells of a result, "works for me", or speaks of a commit is not one of them.
fn accepts(part: &str) -> bool {
    re!(r"(?x)^(?:(?:
        oui|ouais|yes|yep|yeah|yup|ok|okay|d'accord|sure|of\ course|certainly|absolutely|definitely|exactly
        |bien\ (?:sur|entendu)|absolument|certainement|evidemment|carrement|tout\ a\ fait|exactement|volontiers|avec\ plaisir
        |alright|all\ right|bah|ben|bon|ah|oh|well|allez|thing
        |(?:(?:you're|we're|you\ are|we\ are)\ )?good\ to\ go|(?:(?:good|fine|ok|okay|great)\ )?(?:with|by)\ me
        |no\ (?:problem|worries)|(?:pas\ de|aucun)\ (?:souci|probleme)s?
        |en\ (?:parallele|meme\ temps)|in\ parallel|at\ (?:once|the\ same\ time)|together|ensemble|d'un\ coup
        |j'aime(?:\ (?:bien|beaucoup))?(?:\ (?:ca|l'idee))?|i\ (?:really\ )?(?:like|love)\ (?:it|this|that)
        |pour\ moi|for\ me|(?:pour|avec|for|with|to)\ (?:ca|cela|it|this|that|them)|let's|(?:you|we)\ can|(?:tu\ peux|vous\ pouvez|on\ (?:peut|va))(?:\ (?:le|la|les|y))?|valider|accepter
        |(?:c'est|tout\ est|est|sont)\ (?:tout\ |vraiment\ |tres\ )?(?:bon|bien|ok|parfait|nickel|top|super|cool|good|impeccable)(?:\ pour\ moi)?
        |(?:it's|that's|all|it\ is|that\ is|is|are)\ (?:all\ )?(?:good|fine|great|perfect|ok|okay)(?:\ (?:to\ go|for\ me|with\ me|by\ me|to\ me))?
        |c'est\ (?:ca|cela)|(?:that's|that\ is)\ (?:right|correct)|je\ veux\ bien|i\ do|makes\ sense
        |(?:tres\ )?bien|parfait|perfect|nickel|impec(?:cable)?|top|super|cool|nice|great|good|fine|excellent|[ls]gtm|genial|awesome
        |(?:good|great)\ (?:idea|call|plan)|(?:bonne|excellente)\ idee|bon\ plan
        |(?:(?:it|this|that|everything)\ )?(?:looks?|sounds?)\ (?:good|great|fine|ok|perfect)(?:\ to\ me)?
        |(?:(?:ca|tout|cela)\ )?me\ (?:va|vont|convient|conviennent)
        |(?:je\ |j'|i\ )?(?:les?\ |la\ |l')?(?:valide|approuve|approve[sd]?|confirme?d?|accepte?|agreed?)(?:-(?:le|la|les)|\ (?:it|this|that|tout|everything|all|ca))?
        |(?:je\ suis|i'm|i\ am)\ (?:ok|d'accord|good|fine|happy)(?:\ (?:with|avec)\ (?:it|this|that|them|ca|cela))?
        )(?:\ +|$))+$").is_match(part)
}
/// What tells of a result, that it was understood, or that the work is to stay as
/// it is: an order to go on may come with it, but it says no yes of its own.
fn tells(part: &str) -> bool {
    re!(r"^(?:i see|je vois|(?:i )?(?:got it|understood)|(?:j'ai )?compris|(?:bien )?note|noted|(?:(?:it|this|that) )?works for me|(?:(?:ca|tout) )?marche(?: pour moi)?|(?:ca|tout) roule|(?:i(?:'ve| have)?|j'ai) (?:tout )?(?:reviewed|checked|inspected|relu|verifie|examine|inspecte)(?: (?:it|everything|tout))?|(?:no (?:more |other |further )?(?:changes?|edits?|comments?|remarks?)|nothing (?:else )?to (?:change|add|say)|rien (?:d'autre )?a (?:changer|ajouter|redire|dire|signaler)|pas de (?:changements?|modifications?|remarques?))(?: (?:needed|required|necessary|from me|for me|at all))?)$").is_match(part)
}
/// The action that a clause orders with a verb of its own, and whether that verb
/// says it without a yes: "drop it" may only turn the proposal down.
fn acts(part: &str) -> Option<(&'static str, bool)> {
    let order = re!(
        r"(?x)^(?:(?:tu\ peux|vous\ pouvez|on\ peut|you\ can|we\ can)\ )?(?:(?:le|la|les)\ |l')?
        ([a-z]+)(?:[\ -](?:le|la|les|lui|it|this|that|them|ca|cela|(?P<contract>(?:le|the|ce|this)\ contrac?t)))?$"
    )
    .captures(part)?;
    let contract = order.name("contract").is_some();
    if contract && !re!(r"^(?:publish|publie|publier|share|partage|partager)$").is_match(&order[1])
    {
        return None;
    }
    Some(match &order[1] {
        "stop" | "halt" | "arrete" | "arreter" | "stoppe" | "interromps" => ("stop", true),
        "retire" | "retirer" | "withdraw" => ("retire", true),
        "drop" | "cancel" | "remove" | "delete" | "discard" | "close" | "abandon" | "annule"
        | "annuler" | "abandonne" | "abandonner" | "supprime" | "supprimer" | "enleve"
        | "enlever" | "ferme" | "fermer" => ("retire", false),
        "release" | "free" | "libere" | "liberer" | "relache" => ("release", true),
        "land" | "merge" | "integrate" | "ship" | "deliver" | "integre" | "integrer"
        | "fusionne" | "fusionner" | "livre" | "livrer" => ("delivery", true),
        "share" | "partage" | "partager" => ("share", true),
        "publish" | "publie" | "publier" => ("publish", true),
        "unshare" => ("unshare", true),
        "sync" | "synchronise" | "synchroniser" => ("sync", true),
        "recheck" | "reverifie" | "reverifier" => ("recheck", true),
        "review" | "relis" | "relire" => ("review", true),
        "revise" | "reviser" => ("revise", true),
        "ask" | "demande" | "demander" => ("consult", true),
        "retry" | "rerun" | "reessaie" | "reessayer" | "relance" | "relancer" | "reprends"
        | "reprendre" | "resume" | "restart" | "continue" | "continuer" | "poursuis" => {
            ("work", true)
        }
        "recover" | "recupere" | "recuperer" => ("recover", true),
        "reopen" | "rouvre" | "rouvrir" => ("reopen", true),
        _ => return None,
    })
}
/// The actions that a noun may name, as "le retrait" does.
const NAMED: [&str; 6] = ["work", "stop", "retire", "release", "share", "publish"];
/// What a message says yes to when all of it agrees to the start or the action
/// just proposed: "ça me va", "vas-y, lance", "sure, go". Praise alone agrees to
/// nothing, nor does "ok merci", which may only take note, unless it has said
/// how many it is for. An empty answer is for anything. "ticket" may speak of the
/// work alone, and any other names the action that its own verb orders.
fn agrees(text: &str, scope: Option<&Scope>, lauded: bool) -> Option<&'static str> {
    // "Ok so..." has settled nothing yet.
    if unended(text) {
        return None;
    }
    let counted = scope.is_some_and(|scope| scope.all || scope.count != 0);
    let named = scope.is_some_and(|scope| scope.named);
    let thanked = !counted && re!(r"\b(?:merci|thanks?)\b").is_match(text);
    // Without an order, "ah ok" has only seen what was said, "ok alors" goes on,
    // and "it's fine now" tells a result.
    let mut doubt = re!(r"^(?:ah|oh)\b|\b(?:then|alors)[ .,!]*$|\b(?:c'est|tout est|it's|that's|all|it is|that is) (?:\w+ )?(?:bon|bien|ok|okay|parfait|good|fine|great|perfect) (?:now|maintenant)\b").is_match(text);
    // "Retire le partage" is one action, and "annule le retrait" calls one off.
    let text = re!(r"\b(?:retire[rz]?|withdraw|annule[rz]?|cancel|arrete[rz]?|stop|supprime[rz]?|remove|delete|enleve[rz]?|drop) (?:le |la |the |ce |cette |this )(?:partage|publication|sharing|share|contrac?t)\b").replace_all(text, "unshare");
    if re!(r"\b(?:annule[rz]?|cancel|stop|arrete[rz]?|stoppe[rz]?|interromps|suspends?|abandonne[rz]?|drop|skip|forget|oublie[rz]?|retire[rz]?|withdraw|supprime[rz]?|enleve[rz]?|halt|hold|pause) (?:le |la |l'|ce |cet |cette |the |this |that )(?:lancement|demarrage|start|launch|retrait|arret|stop|liberation|release|partage|publication|abandon|withdrawal)\b").is_match(&text) {
        return None;
    }
    let text = re!(r"\b(?:relance[rz]?|rejoue[rz]?|refais|rerun|run) (?:les |the )?(?:tests|checks|controles)(?: again)?\b").replace_all(&text, "recheck");
    let text =
        re!(r"\b(?:try again|(?:run|start) (?:it|that) again)\b").replace_all(&text, "retry");
    // "Oui, laisse tomber" and "on abandonne" give it up in words of their own.
    let text = re!(r"\b(?:laisse[rz]?(?:-(?:le|la|les))? tomber|forget (?:it|about it)|get rid of (?:it|this|that|them))\b").replace_all(&text, "abandonne");
    let text = re!(r"\b(?:continue[rz]|carry on|keep going|poursui(?:s|vez|vre)|enchaine[rz]?)\b")
        .replace_all(&text, "continue");
    let text = re!(r"\bon (abandonne|arrete|annule|retire|libere|livre|integre|fusionne|publie|partage|lance|demarre|commence|continue|relance)\b").replace_all(&text, "$1");
    // "Je confirme l'arrêt" names the action, and the yes is beside it.
    let text = re!(r"(?:\b(?:pour|a|de|for|to|with|avec) )?\b(?:le |la |l'|the |this |that )(lancement|demarrage|start|launch|retrait|arret|stop|liberation|release|partage|publication|abandon)\b").replace_all(&text, |m: &regex::Captures| {
        let kind = match &m[1] {
            "lancement" | "demarrage" | "start" | "launch" => "work",
            "retrait" | "abandon" => "retire",
            "arret" => "stop",
            "liberation" => "release",
            "partage" => "share",
            "publication" => "publish",
            kind => kind,
        };
        format!(", @{kind}, ")
    });
    // "Vas-y lance" says it twice, and "oui retire-le" has left a comma out.
    let text = re!(r"^(oui|ouais|yes|yep|yeah|yup|ok|okay|d'accord|sure) ").replace(&text, "$1, ");
    let text = re!(
        r"(\b(?:to|i))? (lance\w*|demarre\w*|commence\w*|continue|start|launch|run|go|do|fais|vas-y|allez-y|fonce|implement\w*|recheck|retry|retire|arrete|stoppe|libere|abandonne|annule|supprime|ferme|integre|fusionne|livre|publie|partage|stop|withdraw|drop|cancel|release|close|land|merge|ship|publish|share)\b"
    )
    .replace_all(&text, |m: &regex::Captures| {
        if m.get(1).is_some() {
            m[0].to_owned()
        } else {
            format!(", {}", &m[2])
        }
    });
    let (mut plain, mut mild, mut mine, mut fine) = (false, false, false, false);
    let (mut ordered, mut begun, mut act, mut noun) = (false, false, None, None);
    for part in re!(r"[,.;!]+|\b(?:thank you|thanks?(?: a lot| again)?|merci(?: beaucoup| bien)?|please|stp|svp|s'il (?:te|vous) plait|right now|now|maintenant|tout de suite|right away|alors|donc|then|puis|so|and|et)\b").split(&text) {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        if goes(part) || matches!(part, "do" | "fais") {
            ordered = true;
            // "Go on, drop it" only says to do it.
            begun |= begins(part) && (act.is_some() || part != "go on")
        } else if let Some(kind) = NAMED.iter().find(|kind| part.strip_prefix('@') == Some(**kind)) {
            if noun.is_some_and(|other| other != *kind) {
                return None;
            }
            noun = Some(*kind)
        } else if let Some(order) = acts(part) {
            if act.is_some_and(|other: (&str, bool)| other.0 != order.0) {
                return None;
            }
            act = Some(order)
        } else if tells(part)
            // "I'm good" may decline, as "that's ok, thanks" does.
            || re!(r"\bi(?:'m| am) (?:good|fine|ok|okay|happy)$").is_match(part)
            || thanked && re!(r"\b(?:c'est|tout est|it's|that's|all|it is|that is) ").is_match(part)
        {
            doubt = true
        } else if !accepts(part) {
            return None;
        } else {
            plain |= re!(r"\b(?:oui|ouais|yes|yep|yeah|yup|sure|of course|certainly|absolutely|definitely|exactly|bien (?:sur|entendu)|absolument|certainement|evidemment|carrement|tout a fait|exactement|volontiers|avec plaisir|je veux bien|i do|c'est (?:ca|cela)|(?:that's|that is) (?:right|correct)|je suis (?:ok|d'accord)|confirme?d?|valide|approuve|approve[sd]?|agreed?|accepte?|me (?:va|vont|convient|conviennent)|sounds? \w+|(?:good|fine|ok|okay|great|happy|d'accord) (?:with|by|avec) me)\b|^(?:(?:i'm|i am|je suis) )?(?:good|fine|ok|okay|great|happy|d'accord) (?:with|by|avec) (?:it|this|that|them|ca|cela)\b").is_match(part);
            mild |= re!(r"^(?:(?:bah|ben|bon|ah|oh|well|allez) )*(?:ok|okay|d'accord|alright|all right)\b").is_match(part);
            mine |= re!(r"\b(?:[ls]gtm|good to go)\b|\S (?:(?:to|for) me|pour moi)\b|\bpour moi \S").is_match(part);
            fine |= re!(r"^(?:(?:bah|ben|bon) )*(?:c'est|it's|that's|it is|that is|est|sont|is|are) (?:tout |all )?(?:bon|ok|okay|good|fine)\b").is_match(part)
        }
    }
    // "Les trois, c'est bon" says how many. "Tout ça, c'est bon" may only be praise,
    // as "this one is fine" may.
    let number = scope.is_some_and(|scope| scope.count > 1);
    let sure = ordered || !doubt && (plain || mild && !thanked && !lauded || number && fine);
    match act {
        // "Annule et lance" orders two things, as two verbs of their own do.
        Some((kind, _)) if begun && kind != "work" => None,
        Some((kind, _)) if noun.is_some_and(|noun| noun != kind) => None,
        // "Ok, annule" may only turn the proposal down.
        Some((kind, clear)) => (clear || named || ordered || plain && !doubt).then_some(kind),
        None if sure => Some(noun.unwrap_or_default()),
        None => (noun.is_none() && mine && !doubt).then_some("ticket"),
    }
}
/// A few words of agreement, of thanks or of praise, and nothing else: "merci
/// pour ton aide", "ok, le plan est bon". They refuse nothing either.
fn warm(text: &str) -> bool {
    re!(r"(?x)^(?:(?:
        oui|ouais|yes|yep|yeah|yup|ok|okay|d'accord|sure|alright|agreed?|valide|approuve|confirme?d?|approved?
        |merci|thanks?|super|genial|parfait|perfect|great|good|nice|cool|awesome|amazing|excellente?|brilliant|bravo
        |top|nickel|impec(?:cable)?|beau|belle|bon(?:ne)?s?|bien|joue|joli|fine|well\ done|[ls]gtm|love|adore|aime
        |no\ (?:problem|worries)|pas\ de\ souci
        |l[ea]s?|une?|ce|cet|cette|ces|ca|cela|c'est|est|sont|tou[ts]|toutes?|the|an?|that|this|these|those|it|them|is|are|it's|that's
        |all|everything|both|pour|for|to|de|du|des|of|with|avec|by|on|me|moi|je|j'|i|i'm|you|you're|we|tu|va|vont|convient
        |looks?|sounds?|works?|very|really|so|much|lot|again|encore|beaucoup|infiniment|tres|vraiment|trop|aussi|too
        |ton|ta|tes|votre|your|my|mon|ma|aide|help|travail|work|jobs?|boulot|start|plan|tickets?|agents?|proposition|proposal|l'idee|idee|idea
        |and|et|alors|then|ah|oh|eh|ben|bah|well|makes\ sense|now|maintenant|donc|h+m+|euh|uh|um|let's
        |i\ see|je\ vois|got\ it|compris|understood|noted|note|j'aime|lancement|launch|(?:l')?arret|retrait|release|partage
        )(?:[\ ,.;!]+|$))+$").is_match(text)
        && re!(r"\b(?:i see|je vois|got it|compris|understood|noted?|that's it|that is it|oui|ouais|yes|yep|yeah|yup|ok|okay|d'accord|sure|alright|agreed?|valide|approuve|confirme?d?|approved?|merci|thanks?|super|genial|parfait|perfect|great|good|nice|cool|awesome|amazing|excellente?|brilliant|bravo|top|nickel|impec(?:cable)?|beau|belle|bon(?:ne)?s?|bien|joli|fine|well done|[ls]gtm|love|adore|aime|makes sense|no (?:problem|worries)|pas de souci)\b").is_match(text)
}
/// "Lance les tickets" agrees to what begins, and gives nothing up.
fn begins(text: &str) -> bool {
    re!(r"\b(?:lance\w*|demarre\w*|commence\w*|implement\w*|start|launch|run|begin|go on)\b|\b(?:do|fais|faire) .*\b(?:tickets?|taches?|tasks?|jobs?)\b").is_match(text)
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
        && !parts.iter().any(|(s, asks)| *asks || put_off(s) || enough(s))
        && !their_turn(&body)
        && (mere || turn["decision"] == "approve" || re!(r"^(?:(?:oui|yes|ok|d'accord|go ahead|go on|vas-y|allez-y|do it|fais-le|proceed|continue|poursuis)\b|[1-6]$)").is_match(&body))
        && !re!(r"\b(?:but|mais|except|sauf|unless|if|si|wait|attends|attendez|hold|later|plus tard|not|don't|never|no|non|pas|ne|jamais|thanks?|merci|d'abord|before|avant|instead|plutot|nothing|rien|cancel|discard|skip|forget|drop|abandon\w*|annul\w*|oubli\w*|laisse\w* tomber|refus\w*|reject|revert|undo)\b").is_match(&body);
    let off = parts.iter().any(|(s, asks)| *asks || put_off(s)) || their_turn(&body);
    // "Yes, but not the footer" agrees, within a limit.
    let within = yes
        && !order
        && !off
        && !refusal(text)
        && !parts.iter().any(|p| enough(p.0))
        && re!(r"\b(?:but|mais|only|just|seulement|juste|uniquement|except|sauf|with|avec|without|sans)\b").is_match(text)
        && !re!(r"\b(?:if|si|unless|once|when|quand|after|apres|before|avant|until|jusqu'a|tant|wait|hold|attends|attendez|sure|maybe|perhaps|peut-etre|sur|hesit\w*|sais pas|don't know|why|pourquoi)\b").is_match(text);
    // "Non, la première" answers a question as "la première" does.
    let rest = re!(r"^(?:(?:oui|non?|yes|ok|okay|d'accord|merci(?: beaucoup)?|thank you|thanks?(?: a lot)?)\b[,.!; ]*)+").replace(text, "");
    // "Yes, merge it into main" says what becomes of the commit, no more.
    let settles = yes
        && order
        && clauses(&rest).any(|clause| self::order(clause, false))
        && clauses(&rest).all(|clause| {
            !self::order(clause, false)
                || welcomes(clause)
                || delivers(clause)
                || re!(r"^(?:(?:merge|push|ship|tag|put|get|bring|land|install|release|publish|deploy) (?:it|this|that)|(?:mets?|passe|pousse|fusionne|integre|livre|publie|deploie|tague|installe)[rsz]?-(?:le|la|les))(?: (?:to|into|in|on|onto|for|dans|sur|vers|en|pour) (?:(?:the|la|le) )?(?:(?:next|prochaine) )?(?:release|main|master|prod|production|staging|[\w/-]+ branch|branche [\w/-]+))?$").is_match(clause)
        })
        && !re!(r"\b(?:same|meme|this|ce|first|d'abord|before|avant|but|mais)\b").is_match(text);
    let says = !off
        && !turn.b("reviewed")
        && !parts.iter().any(|p| stops(p.0) || opens(p.0))
        && if rest.is_empty() {
            no
        } else {
            !refusal(text) && !re!(r"^(?:i see|je vois|je comprends|i understand|got it|noted|bien (?:recu|note))\b").is_match(&rest)
        };
    // "Yes but the title is wrong" says what to correct.
    let but = yes
        && re!(r"[,.;! ](?:but|mais|however|though|par contre|en revanche|cependant|toutefois) \S")
            .is_match(text);
    let remark = !order
        && !mere
        && (yes || no || courteous(first))
        && (but || parts.iter().any(|p| faulty(p.0)))
        && !parts.iter().any(|(s, asks)| *asks || put_off(s))
        && !their_turn(&body)
        && !re!(r"\b(?:wait|hold on|attends|attendez|later|plus tard|not now|pas maintenant|plutot (?:pas|non)|rather not|not sure|unsure|pas (?:sur|certaine?)|hesit\w*|sais pas|don't know)\b").is_match(text);
    // "Non, en bleu", "oui sauf le footer": too short for a rule to tell what
    // it changes, though it says something of the work on the table.
    let speaks = !order
        && !mere
        && !off
        && !rest.is_empty()
        && !merely(&rest)
        && (rest.len() < text.len() || re!(r"^(?:ca marche|it works)\b").is_match(text))
        && !refusal(text)
        && !parts.iter().any(|p| enough(p.0) || stops(p.0) || opens(p.0) || asking(p.0))
        && !re!(r"^(?:i see|je vois|je comprends|i understand|got it|noted|bien (?:recu|note)|not? (?:sure|idea)|pas sur|je sais pas|i don't know)\b").is_match(&rest);
    if order || agree || remark || within || says || speaks {
        // "Yes, the second one" answers a question. "Ok, I see" does not.
        let picks = re!(r"\b(?:options?|choix|choice|solution|version|variante?|reponse|answer|number|numero) (?:\d|[a-f]\b|one|two|three|un|deux|trois)|\b(?:the|la|le|l') ?(?:first|second|third|fourth|last|premiere?|deuxieme|seconde?|troisieme|quatrieme|derniere?)(?:$|[,.;!]| (?:one|option|choice|solution|version|variante?)\b)|\b(?:both|les deux|celle|celui)\b|\b(?:the|that|this) (?:\w+ )?one\b|\b[1-6]$").is_match(text.trim_end_matches(['.', '!', ' ']));
        json!({"order":order||mere&&own,"mere":mere,"agree":agree,"remark":remark,"within":within,"settles":settles,"picks":picks,"says":says,"speaks":speaks&&(no||!picks)})
    } else {
        V::Null
    }
}
/// Whether a sentence says that something is not as it should be.
fn faulty(s: &str) -> bool {
    if re!(r"\b(?:no need|nothing (?:is |else )?(?:wrong|missing|broken|needs?)|(?:ne |n')manque rien|rien ne manque|pas besoin|trop (?:bien|cool|fort)|not too bad)\b").is_match(s) {
        return false;
    }
    re!(r"\b(?:must|needs?|has to|have to|wrong|missing|broken|incorrect|instead|i'd rather|(?:i want|i meant|i'd like) (?:the|an?|it|you|to|more|less)|il faut|il faudrait|faux|fausse|manque|manquante?s?|plutot|a la place|prefere?|je (?:veux|voudrais) (?:les?|la|une?|que|plus|moins))\b").is_match(s)
        // "That should do" finds no fault.
        || re!(r"\b(?:should|too|doit|doivent|devrait|devraient|trop) \w").is_match(s)
            && !re!(r"\b(?:should|devrait|devraient|doit) (?:do|work|be (?:fine|good|ok|okay|enough)|aller|marcher|suffire|convenir|etre (?:bon|bien))\b").is_match(s)
        || fails(s)
}
/// "Show me the other one": not the change that was shown last.
fn another(s: &str) -> bool {
    re!(r"\b(?:others?|another|first|second|third|previous|next|earlier|autres?|premiere?|deuxieme|seconde?|troisieme|precedente?|suivante?|d'avant)\b").is_match(s)
}
/// "It still crashes", "ça marche pas": the plainest complaints.
fn fails(s: &str) -> bool {
    re!(r"\b(?:marche(?:nt)?|fonctionne(?:nt)?|compile|(?:tests?|suite|build|ci|ca|tout|ils?|elles?) passe(?:nt)?) (?:toujours |encore |du tout |meme )?(?:pas|plus)\b|\b(?:doesn't|does not|didn't|did not|don't|won't|isn't|is not|aren't|not) (?:even |quite )?(?:work(?:ing)?|load(?:ing)?|open(?:ing)?|show(?:ing)?|compile|match|fit|appear|respond|right|what i|aligned)\b|\b(?:c'est|est|sont) (?:toujours |encore )?pas (?:ca|bon|bonne|aligne\w*|correct\w*|normal\w*|ce que|le bon|la bonne)\b|\b(?:still|toujours|encore) (?:the same|la meme|le meme)\b|\b(?:you|t'as|tu as) (?:forgot|missed|oublie\w*)\b").is_match(s)
        || re!(r"\b(?:crash(?:es|ed|ing)?|fail(?:s|ed|ing)?|plante(?:nt)?|bugue(?:nt)?|echoue(?:nt)?)\b").is_match(s)
            && !re!(r"\b(?:no longer|never|not|doesn't|does not|don't|didn't|without|ne|n'|sans) (?:\w+ )?(?:crash|fail|plante|bugue|echoue)|\b(?:plante|bugue|echoue)(?:nt)? (?:plus|pas)\b").is_match(s)
}
/// Whether an approval that names its object speaks of this decision. "I confirm
/// the start" is for whatever starts work.
pub(crate) fn concerns(turn: &V, kind: &str) -> bool {
    match turn.s("approvalFor") {
        "" => true,
        "start" => matches!(kind, "start" | "batch" | "launch" | "retry"),
        "plan" => matches!(kind, "plan" | "start" | "batch" | "launch"),
        // "Lance-le" and "je valide le ticket" have it go on. They end nothing,
        // ask nobody and send nothing out.
        "work" if kind == "consult" => false,
        "work" | "ticket" => !matches!(kind, "stop" | "release" | "retire" | "land" | "share"),
        "delivery" => matches!(kind, "delivery" | "land"),
        named => named == kind,
    }
}
/// Whether a start, an action or a plan waits for a yes: neither a commit, which
/// keeps its own words, nor a question, which has its own answers.
pub(crate) fn proposed(pending: &str) -> bool {
    !matches!(pending, "" | "delivery" | "human-review" | "question")
}
/// What their words are for, once it is known that they answer a start or an
/// action. Said of a commit, they mean the commit.
pub(crate) fn aims(turn: &mut V, pending: &str) {
    let means = turn["means"].take();
    turn.without(&["means"]);
    if proposed(pending) && !turn.has("approvalFor") && means.is_string() {
        turn["approvalFor"] = means
    }
}
/// What `flags` leaves open, once it is known which decision the message
/// answers and whether the last reply proposed something. A yes only settles
/// the decision on the table: without one, it accepts the proposal.
pub(crate) fn place(turn: &mut V, pending: &str, approves: bool, offered: bool) {
    aims(turn, pending);
    let (assent, more, go) = (turn["assent"].take(), turn["more"].take(), turn.b("go"));
    let (ordered, dropped, welcome) = (turn.b("ordered"), turn.b("dropped"), turn.b("welcome"));
    let approves = approves && concerns(turn, pending);
    let granted = turn.b("grants") && approves && pending == "delivery";
    let (agreed, warm) = (turn.has("consents"), turn.b("warm") && !ordered);
    turn.without(&[
        "assent", "more", "go", "ordered", "dropped", "welcome", "grants", "consents", "warm",
    ]);
    // "LGTM" approves the commit on the table as "yes" does, and orders nothing:
    // neither a push nor work on another ticket.
    if granted {
        turn.without(&["canStart", "canCorrect", "changes", "resume", "fixes"]);
        turn.without(&["beyond", "delivers"]);
        turn["decision"] = json!("approve");
        return;
    }
    if go {
        turn["onwards"] = json!(true)
    }
    // "Do it" and "yes to all" say yes to the start or the action just proposed.
    if proposed(pending) {
        if (go || agreed) && approves {
            // What gives work up or sends it out has nothing begin.
            if matches!(pending, "stop" | "release" | "retire" | "land" | "share") {
                turn.without(&["canStart", "canCorrect", "changes", "resume", "fixes"])
            }
            turn["decision"] = json!("approve");
            return;
        }
        // Thanks, praise, or a yes where "publish" is due: it speaks of nothing
        // else, so that their next word may still be for the same proposal.
        let named = turn.s("approvalFor");
        let other = !concerns(turn, pending);
        let here = !other || matches!(named, "ticket" | "plan" | "delivery");
        let plan = other && named == "plan" && turn["decision"] == "approve";
        if plan || (go || agreed || welcome || warm) && !turn.has("decision") && here {
            turn.without(&["decision", "approvalFor"]);
            turn.without(&["canStart", "canCorrect", "changes", "resume", "fixes"]);
            turn["nearly"] = json!(true)
        }
    }
    if pending != "delivery" || more.is_object() {
        turn.without(&["fixes"])
    }
    let order = assent.b("order");
    let fixes = order && !assent.b("mere") || assent.b("remark");
    match pending {
        // Nothing to correct in what they give up, and nothing to start.
        "delivery" | "human-review" if dropped => {
            turn.without(&["canStart", "canCorrect", "changes", "resume"])
        }
        "" if order || assent.b("agree") && offered => {
            // A plain yes also starts the ticket the last reply looked at.
            turn.merge(json!({"canStart":true,"resume":!order||assent.b("resume"),"agreed":(!order).then_some(true)}))
        }
        // "Merci mais ça marche pas", or a yes that keeps something out of it.
        "" if assent.b("remark") && turn.b("changes") || assent.b("within") && offered => {
            turn["canStart"] = json!(true)
        }
        "delivery" if approves && more.is_object() => {
            turn.merge(more);
            turn.merge(json!({"canStart":true,"next":true}))
        }
        // Agreed, though not in words that approve this commit.
        "delivery" | "human-review"
            if !turn.has("decision") && (welcome || assent.b("settles")) =>
        {
            turn.without(&["canStart", "canCorrect", "changes", "resume"]);
            turn["nearly"] = json!(true)
        }
        // "Don't commit yet, rename it first" corrects what is on the table.
        "delivery" | "human-review" if fixes || more.is_object() || turn.b("live") && ordered => {
            turn.merge(json!({"canCorrect":true,"changes":true}))
        }
        "delivery" | "human-review" if !turn.has("decision") && assent.b("speaks") => {
            turn["canCorrect"] = json!(true)
        }
        "question" if order || ["mere", "picks", "says"].iter().any(|k| assent.b(k)) => {
            turn["canAnswer"] = json!(true)
        }
        _ => {}
    }
}
/// What only the draft tool can say: an agent, a model or an effort they name,
/// a review, tests written before the change, a ticket of its own.
fn special(request: &str) -> bool {
    re!(r"\b(?:opus|sonnet|haiku|fable|mythos|codex|gpt|(?:an?|one|another|un|autre) (?:[\w-]+ )?agent|in (?:the )?background|en (?:arriere-plan|tache de fond)|delegate|delegue[rsz]?|confie[rsz]?|(?:re-?)?reviewed|re-?review|(?:an?|une|with|avec|after|apres|then|puis) (?:[\w-]+ )?(?:review|revue)|independent(?:ly)?|independante?s?|relecture|relire|relue?s?|second (?:opinion|avis)|tdd|tests? (?:first|d'abord)|(?:frozen|failing) tests? (?:first|before)|effort|(?:an?|one|two|three|several|separate|new|une?|deux|trois|plusieurs|des|nouveaux?) (?:[\w-]+ )?tickets?|(?:tickets?|commits?) (?:separes?|distincts?|a part|per|each|par)|(?:two|three|several|separate|deux|trois|plusieurs) (?:[\w-]+ )?commits)\b").is_match(request)
}
/// A message typed while the model still works on the one before adds to it, and
/// so does the answer to what it `asked` before it began. What that one forbids
/// holds until this one speaks of it, or agrees to what would lift it. What it
/// ordered can still begin, when `order` tells that nothing has and nobody cut
/// it short.
pub(crate) fn carry(turn: &mut V, before: &V, text: &str, order: bool, asked: bool) {
    if turn.b("quits") {
        turn.without(&["canStart"]);
        // Under way, "I'll do it myself" gives the commit no more than before.
        if asked {
            return;
        }
    }
    let said = own_words(text);
    // "No, leave the test" speaks of it, and lifts nothing.
    let lifts = re!(r"\b(?:tests?|specs?)\b").is_match(&said)
        && !re!(r"\b(?:leave|keep|not|don't|without|laisse\w*|garde\w*|pas|sans) (?:[\w'-]+ ){0,3}(?:tests?|specs?)\b").is_match(&said);
    if before.b("keepTests") && (order || !asked) && !turn.b("frees") && !lifts {
        turn["keepTests"] = json!(true)
    }
    if before.b("live")
        && !turn.b("live")
        && !re!(r"\b(?:commit|push|pousse|livre|deliver|ticket|worktree)").is_match(&said)
    {
        turn["live"] = json!(true);
        // "Tell me when it works and I commit it", then "it works": the model
        // has read what they answer. Nothing else begins a ticket for them, and
        // a word of thanks added to it changes nothing.
        if asked || before.b("still") {
            turn["still"] = json!(true)
        }
        turn.without(&["canStart"])
    } else if order
        && !turn.b("canStart")
        && !turn.b("live")
        && (!turn.b("halts") || asked && turn.b("denies"))
    {
        turn["standing"] = json!(true)
    }
}
pub(crate) fn flags(text: &str) -> V {
    let text = text.trim();
    let norm = fold(text);
    let said = own_words(text);
    // "Vas-y Claude" says no more than "vas-y", nor does the ID of the ticket.
    let bare = re!(r"^claude[, ]+|[, ]+claude\b").replace_all(&norm, "");
    let bare = re!(r"\b(?:(?:les? |the )?tickets? )?r-[0-9a-f]{10}(?:(?:,? (?:et|and|puis|then|\+|&)|,) ?(?:(?:le |the )?ticket )?r-[0-9a-f]{10})*\b").replace_all(&bare, "le ticket");
    // "Oui réglé", "lancé, merci !" tell what is done: only the accent says so.
    let done = re!(r"(?i)^(?:(?:oui|ok|okay|yes|non|merci|parfait|super|bon|c['’]est|tout est|tout|tous|toutes|déjà|bien)[ ,.!]+)*[\p{L}-]+(?:é|ée|és|ées)(?:[ ,.!]+(?:merci|thanks?|thank you|stp|svp|alors|maintenant))*[ .!]*$").is_match(text);
    let told_done = done
        && !re!(r"(?i)(?:valid|approuv|confirm|accept|jou|not)(?:é|ée|és|ées)(?:[ ,.!]+(?:merci|thanks?|thank you|stp|svp|alors|maintenant))*[ .!]*$")
            .is_match(text);
    let trails = unended(&norm);
    let (decision, mut target, reviewed) = if trails || told_done {
        (V::Null, V::Null, false)
    } else {
        permission(&norm)
    };
    // "Oui à tout" says what "oui" does, and of how many.
    let whole = praised(&bare);
    let lauded = whole != bare;
    let scope = scoped(&whole);
    let (rest, count, all, named) = (&scope.rest, scope.count, scope.all, scope.named);
    let request = free_of_tests(&said);
    let after = free_of_tests(&typed_words(&unquoted(text), true));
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
    // "No margin between the cards" refuses nothing.
    let no = re!(r"^non?(?:[, ]|$)").is_match(first)
        && !re!(r"^no (?:problem|worries)\b").is_match(first)
        && !(re!(r"^no [a-z]").is_match(first)
            && !order(&first[3..], false)
            && !re!(r"^no (?:(?:more |other |further )?(?:changes?|edits?|comments?|remarks?)|thanks?|thank|need|wait|stop|please|sorry|actually|it|that|this|these|those|the|an?|i|i'\w+|you|we|he|she|they|there|not|never|don't|do|does|is|are|was|just|only|but|and|then|so|because|let|let's|keep|leave|more|longer|problem|worries|way|idea|one|in|on|at|for|with|to|my|your|its|what|why|how|when|if|still|rather|instead|go|ok|yes|no|nothing|anything|everything)\b").is_match(first));
    let orders = |s: &str, asks: bool| {
        // "No, keep the old name" corrects a delivery, and starts no work.
        let s = if no {
            re!(r"^(?:non?[, ]+)?(?:keep|leave|garde|conserve|laisse)[rz]?\b.*?(?:[,:(] ?|\b(?:and|et|but|mais|then|puis) |$)").replace(s, "")
        } else {
            s.into()
        };
        orders(&s, asks) && !put_off(&s) && !enough(&s)
    };
    let own = !done && orders(first, asks);
    // After a question, "keep it short" speaks of the answer.
    let told = asking(first) || reads(first) || asks && polite(first) == 0;
    let later = parts
        .iter()
        .skip(1)
        .any(|(s, asks)| !(told && shapes(s)) && orders(s, *asks));
    let slash = re!(r"^/[\w:-]+(?:\s|$)").is_match(text);
    let refused = refusal(&request)
        || slash
        || said.is_empty() && !text.lines().any(|line| printed(line.trim()));
    let yes = re!(r"^(?:oui|yes|ok|d'accord|i approve|je valide|j'approuve|je confirme|approve|confirmed|confirm for|i confirm for|supprime le compte|delete account|remove account)\b").find(first)
        .is_some_and(|head| put_off(first) || enough(first) || !re!(r"^[, ]+(?:lance|start|reprends|run|corrige|fix|do it|fais-le)\b").is_match(&first[head.end()..]));
    let closed = re!(r"^(?:stop|annule|annuler|cancel|pause|confie\s*:|express\s*:|delegue\s*:)$")
        .is_match(first);
    let waits = parts.len() == 1
        && re!(r"^(?:wait|hold on|attends|attendez)(?: (?:for me|a (?:sec|second|minute|moment|bit)|un peu|une? (?:minute|seconde|instant)|(?:que je|until i|before you|avant de?) .*))?$").is_match(first);
    let aside = asking(first) || courteous(first) || stops(first) || opens(first);
    let blocked = refused || !later && (yes || no || closed || waits || aside && !own);
    let live = !refused && uncommitted(&request);
    let start = !blocked
        && !live
        && decision.is_null()
        && !folder
        && !profile
        && !re!("^[1-6]$").is_match(text);
    let resume=re!(r"\b(?:lance|lancer|demarre|demarrer|reprends|reprendre|relance|relancer|poursuis|continue|execute|executer|confie|delegue|vas-y|mets?(?:-le)? en route|implemente|fais-le|occupe-toi|go ahead with|start|run|resume|restart|try again|launch|pick up|implement|go for it|do it|work on|proceed)\b").is_match(&request);
    let stop = parts.iter().any(|(s, _)| stops(s))
        && !re!(r"\b(?:ne |n')?(?:stop|arrete|interromps|suspends)\w* pas\b|\b(?:don't|do not|never) (?:stop|pause)|^(?:why|how|comment|pourquoi)\b").is_match(&request);
    let correction = re!(r"^non?[,. ]+").replace(&request, "");
    let correct = no
        && !refused
        && !asking(&correction)
        && (own
            || later
            || re!(r"^(?:corrige|garde|laisse|conserve|ajoute|retire|modifie|change|replace|keep|leave|fix|add|remove|please|mets?|il faut)\b|\b(?:instead|rather|plutot|a la place)\b").is_match(&correction)
                && !parts.iter().any(|p| put_off(p.0) || enough(p.0))
                && !re!(r"\b(?:plutot (?:pas|non)|rather not)\b").is_match(&correction));
    let open=re!(r"^(?:(?:peux-tu|tu peux|stp|can you|could you|please) )?(?:ouvre|rouvre|montre[- ]moi|affiche|reviens sur|donne[- ]moi acces|open|reopen|show(?: me)?|go to|attach to)\b").is_match(&norm)&&
        !re!(r"\b(?:pas|sans|ne|don't|do not|never|not)\b").is_match(&norm);
    let terminal = open
        && re!(r"\b(?:terminal|session|agent|tmux|jaunt|worker|implementeur)\b").is_match(&norm);
    let questions = open && re!(r"\bquestions?\b").is_match(&norm);
    let guide = open && re!(r"\b(?:guide|docs?|documentation|manual|manuel)\b").is_match(&norm);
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
            || re!(r"^(?:(?:est-ce|c'est quoi|qu'est-ce|qui|combien|y a-t-il|does|do|did|was|were|is|are|which|who|can|could|would) |ha(?:s|ve) (?:the|an?|it|this|that|we|you|i|there|any)\b|should (?:i|we|it|the|this|that|there|they|you)\b|when (?:is|are|was|were|does|do|did|will|should|can|would|has|have)\b|quand (?:est|sont|as-tu|est-ce|sera|vas-tu)\b)").is_match(first)
                // "When a loan is late, show it in red" is an order, "is broken" a fault.
                && !re!(r"^(?:(?:quand|when|which|who|qui) [^,]*, |do (?:the|it|this|that|both|all|not)\b|does not\b|(?:is|are) (?:broken|wrong|missing|still|not|empty)\b)").is_match(first));
    let (yes_to, of, full) = permission(rest);
    let yes_to = yes_to == "approve" && !full && !trails;
    // One after the other, where a yes starts them side by side.
    let queued = re!(r"\br-[0-9a-f]{10},? (?:puis|then)\b").is_match(&norm);
    let open_yes = open_to && decision.is_null() && !told_done && !queued;
    let welcome = open_yes && (welcomes(&whole) || (all || !refs.is_empty()) && welcomes(rest));
    // A thumb up alone stands for no word, and "ok, great start" for no end.
    let words = glad().replace_all(text, " ");
    let of_it = all || !refs.is_empty();
    let granted = welcome
        && words.chars().any(char::is_alphabetic)
        && (grants(&bare) || of_it && (yes_to || grants(rest)));
    let warm = open_yes && (warm(&bare) || warm(rest));
    let go = !told_done && goes(&whole);
    // Said of a start or of an action, it also tells for how many jobs. "Les
    // trois" says no more than that number, which has to be right, and "tous"
    // answers for all of them.
    let every = all && re!(r"^(?:tous|toutes|toute la liste|le tout|all)\b").is_match(&whole);
    let alone = (count > 1 || every)
        && re!(r"^(?:please|stp|svp|s'il (?:te|vous) plait|thanks?|thank you|merci|[ .,!])*$")
            .is_match(rest);
    let agreed = if !open_yes {
        None
    } else if yes_to || alone {
        Some("")
    } else {
        agrees(&whole, None, lauded).or_else(|| agrees(rest, Some(&scope), lauded))
    };
    if agreed.is_some() && yes_to {
        target = of
    }
    let means = match agreed {
        None if !go => "",
        Some(of) if !matches!(of, "" | "ticket") => of,
        _ if scope.plan => "plan",
        _ if begins(&whole) => "work",
        Some("") | None if !named => "",
        _ => "ticket",
    };
    let ordered = correct || own || later;
    let changes = !merely(&request) && (ordered || parts.iter().any(|p| faulty(p.0)));
    // Left for later, it may have a ticket already.
    let kept = re!(r"\b(?:reprend\w*|reprenons|finis|termine[rsz]?|terminons|finish|(?:the|le) (?:[\w-]+ ){0,3}ticket|kept|saved|paused|parked|(?:put|set) aside|left off|yesterday|last (?:time|week)|mise? de cote|en pause|gardee?s?|laissee?s?|hier|la (?:derniere fois|semaine derniere))\b").is_match(&request);
    // They give the work up, and ask for nothing else.
    let dropped = clauses(&request).any(gives_up)
        && !clauses(&request).any(|clause| order(clause, false) && !drops(clause));
    // A yes or a no that orders a change can only speak of the delivery on the
    // table. A remark, or anything less clear, is left to the model.
    let fixes = (yes || no || accord.b("order"))
        && open_to
        && decision.is_null()
        && ordered
        && !merely(&request)
        && !welcome
        && !go
        && refs.is_empty()
        && !me(&request)
        && !fate(&request)
        && !apart(&request)
        // The next step, once this one is in.
        && !re!(r"\b(?:la suite|le reste|the rest|(?:next|prochaine?) \w+|\w+ suivante?|(?:etape|phase|point|step|part|lot|ticket|tache) \d|autre (?:sujet|chose)|another thing|new task|branch(?:e?s)?|branche|worktrees?)\b").is_match(&request)
        && !clauses(&request).any(drops)
        // "Ok, now remove the old page" may be for after the commit.
        && !re!(r"^(?:oui|yes|ok|d'accord)[, ]+(?:now|maintenant|then|puis|next|ensuite)\b").is_match(first)
        && !parts.iter().any(|(s, asks)| {
            *asks
                || put_off(s)
                || enough(s)
                || their_turn(s)
                || stops(s)
                || opens(s)
                || re!(r"^(?:\w+[, ]+)?(?:start|launch|run|open|lance|demarre|relance|ouvre)\b")
                    .is_match(s)
                || re!(r"^(?:\w+[, ]+)?(?:show|display|print|open|affiche|montre)[rz]?\b.* (?:results?|tests?|files?|code|diff|output|logs?|lines?|resultats?|fichiers?|lignes?)$")
                    .is_match(s)
        });
    // What a yes or a no opens is an answer, whatever comes next.
    let replies = if no {
        Some("no")
    } else {
        re!(r"^(?:oui|ouais|yes|yep|yeah|ok|okay|d'accord)(?:$|[, ])")
            .is_match(first)
            .then_some("yes")
    };
    let quits = quits(&parts);
    let halts = refused
        || closed
        || waits
        || stop
        || dropped
        || quits
        || parts.iter().any(|p| {
            // "Yes, leave it" and "no, keep it" answer a detail of the work.
            let detail = match replies {
                Some("yes") => holds(p.0),
                Some(_) => holds(p.0) && !re!(r"\b(?:leave|laisse)").is_match(p.0),
                None => false,
            };
            put_off(p.0) || enough(p.0) && !detail
        });
    let shows = opens(first)
        && re!(
            r"\b(?:deliver(?:y|ies)|livraisons?|diff|commit|changes?|changements?|modifications?)\b"
        )
        .is_match(first);
    // "What if I stop, commit and push?" orders nothing.
    let delivers = !live
        && delivers(&request)
        && !asking(first)
        && !parts.iter().any(|(s, asks)| *asks && polite(s) == 0);
    json!({"decision":decision,"confirmFolder":folder,"confirmProfile":profile,"reviewed":reviewed,
        "canCorrect":correct,"approvalFor":target,"refs":refs,"keepTests":free_of_tests(&norm)!=norm&&!tests_wanted(&free_of_tests(&norm)),
        "canAnswer":!folder&&!profile&&(!blocked||decision=="approve"&&!reviewed),
        "canStart":start,"resume":start&&resume,"stop":stop,"openTerminal":terminal,"openQuestions":questions,"openGuide":guide.then_some(true),
        "addressed":addressed_reply(text),"accessHash":access,"delegate":dispatch_order(text),
        "go":go.then_some(true),"warm":warm.then_some(true),"means":(!means.is_empty()).then_some(means),"changes":changes,"fixes":fixes.then_some(true),"asks":answers.then_some(true),"live":live.then_some(true),"delivers":delivers.then_some(true),
        "beyond":onward(&after).then_some(true),"slash":slash.then_some(true),
        "halts":(no||halts).then_some(true),"denies":(no&&!halts).then_some(true),"replies":replies,"quits":quits.then_some(true),
        "special":special(&request).then_some(true),"kept":kept.then_some(true),
        "shows":shows.then_some(true),"another":(shows&&another(&norm)).then_some(true),"ordered":ordered.then_some(true),"dropped":dropped.then_some(true),"welcome":welcome.then_some(true),"grants":granted.then_some(true)
    })
    .with(json!({"consents":agreed.map(|_| count),"assent":accord,"more":more,"hash":key_for(text)}))
    .compact()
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
    fn a_yes_says_how_many_jobs_it_is_for() {
        for (text, count) in [
            ("Oui à tout", 0),
            ("Yes, start them all", 0),
            ("oui, tu peux tout lancer", 0),
            ("Oui pour les trois", 3),
            ("oui aux 3", 3),
            ("Je confirme les trois tickets, merci", 3),
            ("Je confirme le lancement des trois", 3),
            ("Lance les trois.", 3),
            ("yes, for the three of them", 3),
            ("Yes to all three", 3),
            ("Les trois", 3),
            ("Both, please", 2),
            ("Oui, lance-les toutes les deux", 2),
            ("do both", 2),
            ("Je valide le ticket", 1),
            ("Yes to this task", 1),
            ("Oui, retire R-0123456789", 1),
            ("Fais les tickets", 0),
            ("Tous", 0),
            // Two numbers fit nothing.
            ("oui aux deux, lance les trois", -1),
        ] {
            assert_eq!(flags(text)["consents"], count, "{text}");
        }
        // The plainest yes needs no count, and a part of them is not all.
        for text in [
            "oui",
            "Oui je confirme",
            "Oui pour les deux premiers",
            "oui aux points 1 et 3",
            "Ok, tout lancé !",
            "Merci pour tout",
            "Oui à tout ?",
            "Ok merci pour tout",
            "Ok, thanks for the three tickets",
            "Great job on all three",
            "Both look good",
            "Fais des tickets",
        ] {
            assert!(!flags(text).has("consents"), "{text}");
        }
        // What has work begin is no yes to giving it up, nor to sharing it. Said
        // of a commit, the same words mean the commit.
        for (text, named) in [
            ("Oui, lance-le", "work"),
            ("Fais les tickets", "work"),
            ("Je valide le ticket", "ticket"),
            ("Oui, arrête-le", "stop"),
            ("Retire-le", "retire"),
            ("Oui, tu peux le retirer", "retire"),
            ("Le plan me va", "plan"),
            ("Oui, relance les tests", "recheck"),
            ("Yes, ask", "consult"),
            ("Yes, merge it", "delivery"),
            ("Je confirme le lancement des trois", "start"),
            ("Oui à tout", ""),
            ("vas-y", ""),
        ] {
            let mut turn = flags(text);
            let mut commit = turn.clone();
            aims(&mut turn, "retire");
            assert_eq!(turn.s("approvalFor"), named, "{text}");
            aims(&mut commit, "delivery");
            assert!(named == "start" || !commit.has("approvalFor"), "{text}");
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
    fn a_second_message_adds_to_the_first() {
        let order = "Find out why the total is wrong, then fix it without touching the tests.";
        let held = "Fix the total but don't commit.";
        let read = |before: &str, text: &str, order: bool| {
            let mut turn = flags(text);
            carry(&mut turn, &flags(before), text, order, false);
            turn
        };
        let next = read(order, "Why only with a discount?", true);
        assert!(next.b("standing") && next.b("keepTests") && !next.b("canStart"));
        for text in [
            "No, leave it.",
            "Stop.",
            "Wait",
            "Don't change anything.",
            "/clear",
        ] {
            assert!(!read(order, text, true).b("standing"), "{text}")
        }
        // Cut short, only what it forbids is left of it.
        let next = read(order, "Why only with a discount?", false);
        assert!(!next.b("standing") && next.b("keepTests"));
        assert!(!read(order, "You may change the tests too.", true).b("keepTests"));
        let next = read(held, "It is in cart.js.", true);
        assert!(next.b("live") && !next.b("canStart") && !next.b("standing"));
        let next = read(held, "Fine, commit it.", true);
        assert!(!next.b("live"));
        // Seeing to it themselves, they ask for no commit either.
        for text in ["I'll do it myself.", "Later.", "Je m'en occupe.", "Thanks!"] {
            let next = read(held, text, true);
            assert!(next.b("live") && !next.b("still"), "{text}")
        }
        // The model asked something before it began: "no" answers that.
        let read = |before: &str, text: &str, order: bool| {
            let mut turn = flags(text);
            carry(&mut turn, &flags(before), text, order, true);
            turn
        };
        for text in [
            "No.",
            "No, just the total.",
            "Non, seulement le total.",
            "The second one.",
        ] {
            let next = read(order, text, true);
            assert!(next.b("standing") || next.b("canStart"), "{text}");
            assert!(next.b("keepTests"), "{text}");
        }
        for text in [
            "No, leave it.",
            "Stop.",
            "Not now.",
            "Non, plus tard.",
            "Laisse tomber.",
            "Later.",
            "Forget it.",
            "Ok, I'll do it myself.",
            "Je m'en occupe.",
            "Never mind, I'll do it myself.",
            "Laisse, je m'en occupe.",
            "No, forget it, I'll do it.",
        ] {
            let next = read(order, text, true);
            assert!(!next.b("standing") && !next.b("canStart"), "{text}")
        }
        // What stays as it is answers a detail, and stops nothing.
        for text in [
            "Yes, keep it.",
            "Oui, garde-le.",
            "Oui, laisse comme ça.",
            "Keep it.",
            "No, keep it.",
            "No, leave the test.",
        ] {
            let next = read(order, text, true);
            assert!(next.b("standing") || next.b("canStart"), "{text}")
        }
        // Held back by an earlier message, a commit is theirs to ask for again.
        let next = read(held, "It works.", false);
        assert!(next.b("live") && next.b("still"));
        let mut thanks = flags("Thanks!");
        carry(&mut thanks, &next, "Thanks!", false, false);
        assert!(thanks.b("live") && thanks.b("still"));
        assert!(!read(held, "Never mind.", false).b("live"));
        // Once that work is done, only its place is kept.
        let next = read(order, "No.", false);
        assert!(!next.b("standing") && !next.b("keepTests"));
        assert!(read(held, "No, just the total.", false).b("live"));
    }
    #[test]
    fn an_order_that_echoes_the_question_answers_it() {
        let asked = "Should it round up or down?";
        for text in [
            "Round up.",
            "Up.",
            "Fix it.",
            "Corrige-les.",
            "Do as you suggest.",
            "Use option B.",
        ] {
            assert!(echoes(text, asked), "{text}")
        }
        for text in [
            "Add a line to mode.txt.",
            "Also fix the header.",
            "Round the shipping costs too.",
        ] {
            assert!(!echoes(text, asked), "{text}")
        }
        for (text, asked) in [
            ("Make it return 42.", "What should it return?"),
            ("Make it blue.", "What color should it be?"),
            ("Mets-le en bleu.", "De quelle couleur ?"),
            ("Use `toFixed`.", "Should I use `Math.round` or `toFixed`?"),
            (
                "Put it in the settings.",
                "Does it go in the header or the settings?",
            ),
            ("Do both.", "Shall I update the test as well?"),
        ] {
            assert!(echoes(text, asked), "{text}");
            assert!(!echoes("Add a line to mode.txt.", asked), "{asked}");
            assert!(!echoes("Also fix the header.", asked), "{asked}")
        }
        for (text, asked) in [
            ("Drop it.", "Should I keep it or drop it?"),
            ("Tomorrow.", "Should it be due today or tomorrow?"),
        ] {
            assert!(chooses(text, asked), "{text}");
            assert!(!chooses(text, "Should I also rename it?"), "{text}")
        }
        for said in [
            "Shall I update the test instead?",
            "Shall I fix cart.js and the test?",
            "Je mets à jour les tests aussi ?",
        ] {
            assert!(frees_tests(said), "{said}")
        }
        for said in [
            "Shall I fix the total?",
            "Shall I fix it and leave the tests unchanged?",
            "I can fix it in cart.js; I won't touch the tests.",
            "I can fix it, and the existing tests will still pass.",
            "Je peux corriger cart.js, les tests ne bougent pas.",
            "Shall I fix it and run the tests?",
            "- update the label\n- the tests expect 41",
        ] {
            assert!(!frees_tests(said), "{said}")
        }
        let code = "Should I update the test or the code?";
        assert!(whole("Yes, update it.", code) && !whole("Yes, the code.", code));
    }
    #[test]
    fn another_name_for_the_commit_is_asked_for() {
        for text in [
            "The title of the commit is wrong.",
            "Rename it.",
            "Appelle le commit autrement.",
            "It must be “fix: round once”.",
        ] {
            assert!(names_commit(text, "fix: round once"), "{text}")
        }
        for text in ["", "No, use 43 instead.", "The label must say Download."] {
            assert!(!names_commit(text, "fix: keep 42"), "{text}")
        }
    }
    #[test]
    fn what_only_the_draft_tool_can_say_is_known() {
        for msg in [
            "Fix the total with Haiku.",
            "Let Haiku fix the total.",
            "Fais-le faire à Haiku.",
            "Fix both in two commits.",
            "Corrige le total avec Sonnet.",
            "Have an agent fix the total.",
            "Fais corriger le total par un autre agent.",
            "Fix the total in the background.",
            "Fix the total and have it reviewed independently.",
            "Corrige le total, avec une relecture.",
            "Fix the total, tests first.",
            "Crée un ticket pour le total.",
            "Do it in two separate tickets.",
            "Corrige le total, effort max.",
        ] {
            assert!(flags(msg).b("special"), "{msg}")
        }
        for msg in [
            "Fix the total.",
            "Change the background colour.",
            "Fix the review page.",
            "Fix the failing test.",
            "Corrige le libellé des agents.",
            "Use your agents in parallel to fix the three pages.",
            "Fix the tickets list.",
        ] {
            assert!(!flags(msg).b("special"), "{msg}")
        }
        for msg in [
            "Now do the note we kept for later.",
            "Finish the footer ticket.",
            "Reprends le footer.",
            "Termine la page des prêts.",
        ] {
            assert!(flags(msg).b("kept"), "{msg}")
        }
        assert!(!flags("Fix the total.").b("kept"));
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
        for msg in [
            "Ouvre le guide",
            "Montre-moi la doc de Relais.",
            "Open the Relais guide.",
            "Can you show me the documentation?",
        ] {
            assert!(flags(msg).b("openGuide"), "{msg}");
        }
        for msg in [
            "N’ouvre pas le guide",
            "Mets ces deux correctifs dans la liste et lance-la.",
            "Write the guide of the new route.",
            "Where is the guide?",
        ] {
            assert!(!flags(msg).b("openGuide"), "{msg}");
        }
    }
}
