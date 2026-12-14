// Keep explicit approvals separate from implementation requests. Only these
// flags and a hash of the message are needed by the conversation tools.
export const dispatchOrder = (text: string) =>
  /^\s*(?:confie|délègue|delegue|delegate|express)[ \t]*:\s*\S/iu.test(text);

const protectTests = [
  /\b(?:sans (?:modifier|changer|toucher)|ne (?:modifie|change|touche) pas|ne pas (?:modifier|changer|toucher)) (?:aux |a |les |des |mes )*(?:fichiers? de )?(?:tests?|specs?)\b/g,
  /\b(?:without (?:editing|changing|modifying)|(?:do not|don't) (?:change|edit|modify|touch)|keep) (?:the |our |existing )*(?:tests?|specs?)\b/g,
  /\b(?:tests?|specs?) (?:en lecture seule|inchanges?|read[- ]only|unchanged)\b/g,
  /\b(?:tests?|specs?)\b(?: existants?| unitaires?| actuels?| en place)?[, ]+(?:sans (?:les |y )?(?:modifier|changer|toucher)|without (?:editing|changing|modifying) them)\b/g,
];
const vetoes = [
  /\b(?:sans (?:rien |le |la |les )?(?:lancer|executer|modifier|deleguer|changer|demarrer|implementer|coder)|ne (?:pas|rien) (?:lancer|modifier|deleguer|executer|faire|changer))\b/,
  /\b(?:ne |n')?(?:lance|confie|delegue|modifie|fais|change|execute|demarre|implemente|code|touche|corrige|publie|reprends|relance)\w* (?:surtout |absolument )?(?:pas|rien|aucun)\b/,
  /\b(?:lecture seule|brouillon seulement|seulement un (?:plan|brouillon|ticket)|juste un (?:plan|brouillon)|pas (?:de |d')?(?:lancement|implementation|correction)|pas encore|pas maintenant)\b/,
  /\b(?:(?:do not|don't|never) (?:run|start|change|edit|launch|delegate|implement|execute|resume|publish|fix|touch|modify)|read[- ]only|draft only|(?:just|only) (?:explain|plan|draft)|without (?:starting|running|making changes)|not yet|not now)\b/,
  /^(?:comment |pourquoi |quels? |quelles? |ou |explique|montre[- ]moi|liste |what |where |why |how |explain |show me |no(?:n)?[,. ]|\/|>|```)/,
  /^(?:non|no|stop|annule|annuler|cancel|pause|confie\s*:|express\s*:|delegue\s*:)[!. ]*$/,
  /^(?:oui|yes|ok|d'accord|i approve|je valide|j'approuve|je confirme|approve|confirmed|confirm for|i confirm for|supprime le compte|delete account|remove account)\b(?![, ]+(?:lance|start|reprends|run|corrige|fix|do it|fais-le)\b)/,
  /^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)|i(?:'ve| have)? (?:reviewed|checked|inspected)|merci|thanks?|thank you|looks good|ca marche)\b/,
];
const startRequest =
  /\b(?:lance|lancer|demarre|demarrer|reprends|reprendre|relance|relancer|poursuis|continue|execute|executer|confie|delegue|vas-y|mets?(?:-le)? en route|implemente|fais-le|occupe-toi|go ahead with|start|run|resume|restart|try again|launch|pick up|implement|go for it|do it|work on|proceed)\b/;
const stopRequest =
  /^(?:(?:please|stp|tu peux|can you|peux-tu|ok)\s+)?(?:stop|pause|suspend|suspends|arrete|arreter|interromps|mets?(?:-le)? en pause|halt|interrupt)\b/;
export function turnIntent(text: string) {
  const prompt = text.trim();
  const norm = prompt
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/\s+/g, ' ');
  // Narrow, whole-message phrases only. A qualified yes cannot silently approve.
  const agree = norm
    .replace(/^(oui|yes|ok), +/, '$1 ')
    .replace(/^(?:oui|yes|ok)[, ]+(?=je valide|j'approuve|i approve|approve|publie|publish|valide)/, '')
    .replace(/[.! ]+$/, '');
  const reviewed =
    /^(?:j'ai (?:tout )?(?:relu|verifie|examine|inspecte)(?: (?:le diff|les fichiers|les changements|la modification))?,? (?:et )?je (?:valide|confirme)|i(?:'ve| have)? (?:reviewed|checked|inspected)(?: (?:the )?(?:diff|files|changes|everything|it))?,? (?:and )?(?:i )?approve)$/.test(
      agree,
    );
  const approval = agree.match(
    /^(?:oui|ok|d'accord|je valide|valide|j'approuve|approuve|yes|i approve|approve|approved|go ahead|confirme|je confirme|confirm|confirmed)(?: (?:le|la|ce|cette|pour le|pour la|the|this|for the) (plan|livraison|commit|delivery|lancement|start))?$/,
  );
  const target = approval?.[1];
  const decision =
    approval || reviewed
      ? 'approve'
      : /^(?:publie|publish)(?: la (?:pr|mr)| the (?:pr|mr))?$/.test(agree)
        ? 'publish'
        : undefined;
  let request = norm;
  for (const rule of protectTests) request = request.replace(rule, ' ');
  const veto = !request.trim() || vetoes.some((rule) => rule.test(request));
  const refs = [...new Set(prompt.match(/\bR-[\dA-F]{10}\b/gi)?.map((id) => id.toUpperCase()))].slice(
    0,
    12,
  );
  const correction = norm.replace(/^(?:no|non)[,. ]+/, '');
  const canCorrect =
    correction !== norm &&
    /^(?:corrige|garde|ajoute|retire|modifie|change|replace|keep|fix|add|remove|please|mets?|il faut)\b/.test(
      correction,
    ) &&
    !vetoes.some((rule) => rule.test(correction));
  const confirmFolder = /^(?:je confirme ce dossier|(?:i )?confirm this folder)$/.test(agree);
  const confirmProfile = /^(?:je confirme ce profil|(?:i )?confirm this profile)$/.test(agree);
  const canStart = !veto && !decision && !confirmFolder && !confirmProfile && !/^[1-4]$/.test(prompt);
  return {
    decision,
    confirmFolder,
    confirmProfile,
    reviewed,
    canCorrect,
    approvalFor: target
      ? target === 'plan'
        ? 'plan'
        : ['lancement', 'start'].includes(target)
          ? 'start'
          : 'delivery'
      : undefined,
    refs,
    keepTests: request !== norm,
    canAnswer: !confirmFolder && !confirmProfile && (!veto || !!approval),
    canStart: canStart && !stopRequest.test(request),
    resume: canStart && startRequest.test(request) && !stopRequest.test(request),
    stop:
      stopRequest.test(request) &&
      !/\b(?:ne |n')?(?:stop|arrete|interromps|suspends)\w* pas\b|\b(?:don't|do not|never) (?:stop|pause)|^(?:why|how|comment|pourquoi)\b/.test(
        request,
      ),
  };
}
