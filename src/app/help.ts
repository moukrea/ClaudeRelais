export const englishHelp = `Claude Relais · Claude Code sessions and verified tickets

Start here
  claude-relais                          Talk to the orchestrator for this folder
  claude-relais -c                       Continue the last workspace or project conversation
  claude-relais where                    Check the profile, path and permissions without inference
  claude-relais guide --open             Open the illustrated guide
  claude-relais setup --dedicated        Accept permission bypass on this device
  claude-relais setup --standard         Restore standard permissions and scoped tools
  claude-relais init --space Studio      Link a non-Git parent folder to a workspace
  claude-relais init --check 'npm test'  Link the current repository to a project
  claude-relais init --discover          Preview repositories in this directory
  claude-relais space list | space detach Studio [--apply]
  claude-relais doctor                   Check the device and project settings
  claude-relais verify                   Run checks on a copy of the base without inference
  claude-relais demo --open              Show a disposable dashboard with sample tickets
  claude-relais lab                      Verify a ticket in a disposable repository without inference

Conversation
  claude-relais [--name topic] [-c] [--direct | --full] [--journal] [--no-delegate]
  An implementation request can start one ticket. --no-delegate disables dispatch.
  --direct removes ticket tools. Direct work can still change files in your folder.
  claude-relais topics [topic] [--save text | --stdin]
  claude-relais --name topic [--fresh | --resume-explicit | --from-session UUID]
  claude-relais --dry-run                Preview the session without starting Claude
  claude-relais tune [--ttl 1h] [--subagent-ttl 5m] [--lead-output 8000]
  claude-relais usage [--audit] [--session UUID | --file path | --days 7]
  claude-relais usage --relais [--project id] [--days 30]
  claude-relais stats [--project id] [--space name] [--days 30]

Tickets
  claude-relais quick "Title" --scope file --criteria "Expected result"
  Use --dry-run to preview or --no-run to save without starting Claude.
  claude-relais ticket "Title" --scope src --criteria "..." --proof tests
  claude-relais bundle file.json | ID [--start] [--budget USD]
  claude-relais status [--all] [--project id] [--space name] [--json]
  claude-relais show ID | diff ID | inbox | triage
  claude-relais status --findings | follow ID N --criteria "..." --scope src
  claude-relais edit ID [--title ...] [--scope ...] [--depends ID,ID]
  claude-relais go [ID] [--background | --manual] [--budget USD]
  claude-relais launch ID | queue --project id --budget USD [--limit 3]
  claude-relais stop ID | recover ID | retire ID | release ID | reopen ID
  claude-relais answer ID "Answer" | approve ID --start | correct ID "Details"
  claude-relais approve ID --commit SHA  Approve the verified result before land
  claude-relais review ID | land ID | sync ID | recheck ID
  claude-relais review ID --manual --commit SHA [--summary text | --reason issue]
  claude-relais red ID | check ID | finish ID "Summary"  (manual mode)
  claude-relais consult ID "Question"     Bounded review of a local session

Team and usage
  claude-relais dashboard [--port 8788] [--open] [--global] | web-code
  claude-relais login https://… --profile team [--bootstrap --account name]
  claude-relais admin invite account | grant account project reader|member|manager
  claude-relais admin account name | web-code name | members project
  claude-relais admin revoke account project | devices | revoke-device id
  claude-relais admin accounts | remove-account account [--apply]
  claude-relais admin project id --space Studio | update-project id --space Studio
  claude-relais profile use name | profiles | whoami | projects
  claude-relais profile pin [name] | profile unpin   Remember a profile at this linked root
  claude-relais store deploy | bench --real --budget USD [--runs 3]
  claude-relais report file.json         Compare results without paid inference
  claude-relais store backup file.sqlite --profile local
  claude-relais store migrate --profile team --project ID [--apply]

Lists, usage statistics and dashboard follow this folder. --global shows the whole profile.
Use lowercase profile and project IDs without spaces.
Language follows the system. Override with --lang en|fr|system or RELAIS_LANG.
Illustrated guide · https://moukrea.github.io/ClaudeRelais/en/`;
