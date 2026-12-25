"""Install an unprivileged macOS launch agent for the current local Folio database."""
import os
import plistlib
import secrets
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
label = "dev.usefolio.local-operations"
agent = Path.home()/"Library/LaunchAgents"/(label+".plist")
token = root/"data/metrics.token"
if not (root/"data/postgres.enabled").is_file() or os.getenv("FOLIO_POSTGRES_DSN") or os.getenv("FOLIO_KMS_KEY"):
    raise SystemExit("Use the local PostgreSQL development configuration.")
if not token.exists():
    with os.fdopen(os.open(token,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as file:
        file.write(secrets.token_urlsafe(40))
config = dict(Label=label, ProgramArguments=[sys.executable,"-m","app.watchdog"],
              WorkingDirectory=str(root), RunAtLoad=True, StartInterval=600,
              EnvironmentVariables=dict(FOLIO_LOCAL_DEV="1",PYTHONPATH=str(root/"data/pg-runtime")),
              ProcessType="Background")
if agent.exists() and plistlib.loads(agent.read_bytes()) != config:
    raise SystemExit("Existing agent configuration differs. Review it before replacing.")
if not agent.exists():
    with agent.open("xb") as out:
        plistlib.dump(config,out)
domain = "gui/"+str(os.getuid())
if subprocess.run(["launchctl","print",domain+"/"+label],capture_output=True).returncode:
    subprocess.run(["launchctl","bootstrap",domain,str(agent)],check=True)
else:
    subprocess.run(["launchctl","kickstart",domain+"/"+label],check=True)
