#!/usr/bin/env bash
set -eu
repo_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
output="$(mktemp -d "${TMPDIR:-/tmp}/carl-apps-script.XXXXXXXX")"
cp "$repo_dir/display/model.js" "$output/Model.gs"
for name in Coach Queue Store GitHub Main; do
  cp "$repo_dir/apps-script/$name.js" "$output/$name.gs"
done
cp "$repo_dir/apps-script/appsscript.json" "$output/"
printf '%s\n' "$output"
