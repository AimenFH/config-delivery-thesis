#!/bin/zsh
set -u

cd "${0:A:h}/.."

full=(s1 s2 s3 s4 s5 s1-hardened-control)
smoke=(s1-smoke s2-smoke s3-smoke s4-smoke s5-smoke s1-hardened-control-smoke)

if [[ $# -eq 0 ]]; then
  campaigns=($full)
elif [[ $1 == --smoke ]]; then
  campaigns=($smoke)
else
  campaigns=("$@")
fi

for c in $campaigns; do
  if [[ ! -f campaigns/$c.json ]]; then
    echo "No campaign file campaigns/$c.json" >&2
    exit 64
  fi
done

jar=tools/experiment-runner/target/experiment-runner.jar
if [[ ! -f $jar ]]; then
  echo "No runner jar at $jar, build it first" >&2
  exit 64
fi

mkdir -p results/raw results/aggregated
log=results/raw/run-campaigns-$(date +%Y%m%d-%H%M%S).log

say() {
  echo "=== $(date '+%F %T') $1" | tee -a $log
}

notify() {
  osascript -e "display notification \"$1\" with title \"Thesis campaigns\"" >/dev/null 2>&1 || true
}

aggregate() {
  local folder=$1
  local target=results/aggregated/${folder:t}
  mkdir -p $target/approaches
  cp $folder/campaign.json $folder/fingerprint.json $target/ 2>/dev/null
  cp $folder/runs.csv $folder/summary.csv $target/ 2>/dev/null
  cp $folder/approaches/*.json $target/approaches/ 2>/dev/null
  cp $folder/*.meta.json $target/ 2>/dev/null
  say "copied the small files of ${folder:t} to $target"
}

say "campaigns: $campaigns"
for c in $campaigns; do
  for attempt in 1 2; do
    before=(results/raw/*_$c(N/))
    say "START $c attempt $attempt"
    caffeinate -dims java -jar $jar --campaign campaigns/$c.json >> $log 2>&1
    rc=$?
    after=(results/raw/*_$c(N/))
    folder=${${after:|before}[-1]:-}
    say "END $c attempt $attempt exit $rc folder ${folder:t}"
    [[ -n $folder ]] && aggregate $folder
    case $rc in
      0)
        notify "$c finished, every approach has its valid runs"
        break
        ;;
      1)
        if [[ $attempt -eq 1 ]]; then
          say "RETRY $c: the campaign stopped early, its folder is kept"
          notify "$c stopped early, starting it once more"
        else
          say "GIVE UP $c: stopped early twice, going on"
          notify "$c stopped early twice, going on to the next campaign"
        fi
        ;;
      2)
        say "SHORT $c: blocks used up with too few valid runs, not repeated"
        notify "$c ended with too few valid runs, going on"
        break
        ;;
      *)
        say "FAILED $c: the runner itself failed with exit $rc, not repeated"
        notify "$c: the runner failed with exit $rc, going on"
        break
        ;;
    esac
  done
done
say "ALL DONE"
notify "All campaigns done, see $log"
