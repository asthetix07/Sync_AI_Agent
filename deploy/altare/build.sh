#!/bin/bash
# Run only as syncai. The active checkout is never changed during a build.
set -euo pipefail
cd /opt/syncai
[[ $1 =~ ^(blue|green)$ && $2 =~ ^[0-9a-f]{40}$ ]]
slot=$1
sha=$2
[[ $(readlink -f current) != "$PWD/$slot" && ! -L $slot ]]
if [[ -d $slot ]]; then
    [[ -f $slot/.syncai-slot ]]
    python3 -I -c 'import shutil,sys; shutil.rmtree(sys.argv[1])' "$slot"
fi
mkdir "$slot"
cd "$slot"
touch .syncai-slot
git init -q
git remote add origin https://github.com/asthetix07/Sync_AI_Agent.git
timeout 150 git fetch --depth=1 origin refs/heads/master
[[ $(git rev-parse FETCH_HEAD) == "$sha" ]]
git checkout -q --detach "$sha"
[[ ! -L backend && ! -L Frontend && ! -e backend/.env && ! -e Frontend/.env.local ]]
ln -s ../../backend.env backend/.env
cp ../frontend.env Frontend/.env.local
python3 -m venv backend/.venv
backend/.venv/bin/pip install --disable-pip-version-check --timeout 35 -r backend/requirements.txt
backend/.venv/bin/pip check
cd Frontend
npm ci --no-audit --no-fund
npm run build
test -s .next/BUILD_ID
