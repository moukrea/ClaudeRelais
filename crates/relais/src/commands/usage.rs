use super::*;
use crate::usage::*;

pub(super) fn usage(o: &Opts) -> Result<V> {
    check!(
        !o.has("audit") || (!o.has("relais") && o.args.is_empty()),
        400,
        "--audit requires Claude transcripts. Select --days, --session or --file."
    );
    check!(
        [
            o.has("days"),
            o.has("file"),
            o.has("session"),
            !o.args.is_empty()
        ]
        .into_iter()
        .filter(|x| *x)
        .count()
            <= 1,
        400,
        "Choose a time range, file, session or ticket."
    );
    let since = now() - o.int("days", 7, 1, 3650)? * DAY;
    if o.has("relais") {
        check!(
            o.args.is_empty() && !o.has("session") && !o.has("file"),
            400,
            "Choose either a Relais report or a specific session."
        );
        let data = breakdown(&State::here()?, since, o.get("project"), &V::Null, None)?;
        if o.has("json") {
            return Ok(data);
        }
        let rows = data["rows"].list();
        if rows.is_empty() {
            println!(
                "{}",
                tr("No Relais runs were recorded for this profile in the selected period.")
            )
        } else {
            for m in rows.iter().chain(std::iter::once(&data["total"])) {
                let u = &m["usage"];
                let cost = u["usd"]
                    .as_f64()
                    .map_or_else(|| "—".into(), |x| format!("{x:.5}"));
                output::print(
                    o,
                    &json!({"source":m["label"].as_str().unwrap_or("Total"),"sessions":m["sessions"],(tr("resumes")):m["resumes"],(tr("requests")):u["requests"],"tokens":m["tokens"],
                    (tr("cacheRead")):u["read"],(tr("peak")):u["peak"],(tr("failures")):m["failed"],(tr("incomplete")):m["partial"],(tr("knownUSD")):cost}),
                )
            }
        }
        println!("{}",tr("Local usage by start date. Known costs exclude lead conversations and calls with unreported costs."));
        if data.i("unreadable") > 0 {
            println!(
                "{}{}",
                data.i("unreadable"),
                tr(" unreadable line(s) skipped.")
            )
        }
        return Ok(V::Null);
    }
    if !o.args.is_empty() {
        return Ok(Client::here()?.ticket(o.arg(0))?["usage"].take());
    }
    let path = if let Some(id) = o.get("session") {
        transcript(id).ok_or_else(|| fault(404, "No transcript at this location"))?
    } else if let Some(f) = o.get("file") {
        absolute(f)?
    } else {
        projects()?
    };
    check!(path.exists(), 404, "No transcript at this location");
    let report = profile(
        &path,
        if o.has("file") || o.has("session") {
            0
        } else {
            since
        },
        o.has("audit"),
    )?;
    if o.has("json") {
        return Ok(report);
    }
    for (label, k) in [
        ("Sessions", "main"),
        (tr("Subcontexts"), "subagents"),
        ("Total", "total"),
    ] {
        let x = &report[k];
        let u = &x["usage"];
        output::print(
            o,
            &json!({"source":label,(tr("contexts")):x["contexts"],(tr("requests")):u["requests"],(tr("input")):u["input"],
            (tr("output")):u["output"],(tr("read")):u["read"],(tr("write5m")):u["write5"],(tr("write1h")):u["write60"],"total":x["totalTokens"],(tr("peak")):u["peak"],"TTL":x["suggestedTTL"]}),
        )
    }
    for (label, k, setting) in [
        ("Sessions", "main", "promptCacheTtl"),
        (tr("Subcontexts"), "subagents", "subagentPromptCacheTtl"),
    ] {
        let x = &report[k];
        let ttl = x.s("suggestedTTL");
        let [five, hour] = ["write5", "write60"].map(|w| x["usage"].i(w));
        // Most of what they wrote was kept for the other duration.
        if (ttl == "1h" && five > hour) || (ttl == "5m" && hour > five) {
            println!(
                "{label} · {}\"{setting}\": \"{ttl}\"",
                tr("another cache duration would have cost less. In the settings of Claude Code · ")
            )
        }
    }
    println!(
        "{}{}{}{}",
        report.i("duplicates"),
        tr(" duplicates removed · "),
        report.i("ignored"),
        tr(" lines skipped · no prices applied")
    );
    if report.has("outputs") {
        let x = &report["total"];
        let pct = x.n("tokensFrom100k") * 100. / x.n("totalTokens").max(1.);
        println!(
            "{}{}{}{pct:.1}{}{}{}",
            tr("From 100,000 tokens · "),
            x.i("requestsFrom100k"),
            tr(" requests · "),
            tr(" % of all tokens · "),
            x.i("returnsOver1hFrom100k"),
            tr(" returns after more than one hour")
        );
        println!(
            "{}{}{}{}{}{}",
            tr("Breaks longer than 5 min up to 1 h · "),
            x.i("gapsFrom5mTo1h"),
            tr(" of "),
            x.i("gaps"),
            tr(" intervals. Over an hour · "),
            x.i("gapsOver1h")
        );
        if x.i("returnsOver1hFrom100k") > 0 {
            println!("{}",tr("When returning to a long, cold conversation, compare a full resume with an updated note using --fresh."))
        }
        let tools = report["outputs"]["tools"].list();
        if tools.is_empty() {
            println!("{}", tr("No readable tool output in this selection."))
        } else {
            for row in tools {
                output::print(
                    o,
                    &json!({(tr("tool")):row["tool"],(tr("results")):row["calls"],(tr("errors")):row["failed"],(tr("characters")):row["characters"],
                    "max":row["largest"],"> 8 000":row["over8000"],(tr("repeats")):row["repeated"],(tr("repeatedCharacters")):row["repeatedCharacters"]}),
                )
            }
            println!("{}",tr("Tool text in transcripts, excluding media. Exact repeats of at least 1,024 characters per tool in one context. Character counts do not measure tokens or savings."));
            for tip in report["outputs"]["tips"].strings() {
                println!("· {tip}")
            }
        }
    }
    Ok(V::Null)
}
