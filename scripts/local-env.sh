#!/usr/bin/env bash
# 로컬에서 프론트(5173)·백엔드(3000)를 운영과 같은 설정으로 띄우기 위한 .env.local 두 개를 만든다.
#   apps/backend/.env.local  — Cloud Run admin-backend의 일반 환경 변수 + ADMIN_BACKEND_SECRETS 묶음
#   apps/frontend/.env.local — API 주소(localhost:3000)와 Supabase 공개 값
# 둘 다 .gitignore 대상이다. 주의: 운영 DB·Notion을 그대로 쓰므로 로컬에서 저장하면 실제 데이터가 바뀐다.
# 필요: gcloud 로그인(gh-adminpage 접근 권한). 사용: bash scripts/local-env.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT=gh-adminpage

SERVICE_JSON="$(gcloud run services describe admin-backend --region asia-northeast3 --project "$PROJECT" --format=json)"
SECRETS_JSON="$(gcloud secrets versions access latest --secret=ADMIN_BACKEND_SECRETS --project "$PROJECT")"

SERVICE_JSON="$SERVICE_JSON" SECRETS_JSON="$SECRETS_JSON" ROOT="$ROOT" python3 - <<'PY'
import json, os
service = json.loads(os.environ["SERVICE_JSON"])
env = {}
for container in service["spec"]["template"]["spec"]["containers"]:
    for item in container.get("env", []):
        if "value" in item:
            env[item["name"]] = item["value"]
env.update({k: str(v) for k, v in json.loads(os.environ["SECRETS_JSON"]).items()})
env["ALLOWED_ORIGINS"] = "http://localhost:5173,https://admin.ghsnu.com"

def line(key, value):
    return f'{key}="' + value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'

root = os.environ["ROOT"]
with open(f"{root}/apps/backend/.env.local", "w") as f:
    f.write("\n".join(line(k, v) for k, v in sorted(env.items())) + "\n")
frontend = {
    "VITE_API_BASE_URL": "http://localhost:3000",
    "VITE_SUPABASE_URL": env.get("NEXT_PUBLIC_SUPABASE_URL", ""),
    "VITE_SUPABASE_ANON_KEY": env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY", ""),
    "VITE_SLACK_EXPORT_CLIENT_ID": env.get("SLACK_EXPORT_CLIENT_ID", ""),
}
with open(f"{root}/apps/frontend/.env.local", "w") as f:
    f.write("\n".join(line(k, v) for k, v in frontend.items()) + "\n")
print(f"backend: {len(env)}개, frontend: {len(frontend)}개 값을 썼습니다.")
PY
