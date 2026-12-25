"""Opt-in live evaluation with synthetic inputs only. One generation per case."""
import argparse
import json
from . import ai, validator
from .registry.instances import props_for

CARD = """export interface FinancialSummaryCardProps { title:string; amount:string; }
export function FinancialSummaryCard({title,amount}:FinancialSummaryCardProps){
 return <article><h3>{title}</h3><strong>{amount}</strong></article>
}"""
LIBRARY = {
    "FinancialSummaryCard":CARD,
    "StatusBadge":'export function StatusBadge({label}:{label:string}){return <span>{label}</span>}',
    "TeamHeader":'export function TeamHeader({title}:{title:string}){return <h1>{title}</h1>}',
}
CASES = {
    "finance": ("Reuse FinancialSummaryCard for Revenue, Expenses and Net Profit. "
                "Build a responsive dashboard with $120 revenue and $70 expenses. Calculate net profit. "
                "Use a filter and a transaction table.", ["FinancialSummaryCard"]),
    "team": ("Build a responsive employee directory with search and a grid of users. "
             "Reuse TeamHeader for the heading and StatusBadge for Active and Away. "
             "Render each status once. Inline all other markup.", ["TeamHeader","StatusBadge"]),
    "form": ("Create an accessible email signup form component with a labeled email input, "
             "validation, submit button and responsive styles.", []),
}


def evaluate(workspace, case):
    brief, names = CASES[case]
    library = {name:LIBRARY[name] for name in names}
    schemas = {key:props_for(key, value) for key,value in library.items()}
    result = ai.generate("page" if names else "component", brief, workspace_id=workspace,
                         library=library, prop_schemas=schemas, required=names, single_attempt=True,
                         context_prompt="Synthetic library named exports and typed data props: "+json.dumps(schemas))
    if result.get("warning") or result["source"] == "builtin":
        return dict(case=case, passed=False, error="No provider result")
    report = validator.validate_artifact(result,brief)
    failed = [check["name"] for check in report["checks"] if not check["passed"]]
    return dict(case=case, provider=result["source"], passed=not failed, failed=failed,
                checked=result.get("checkedInstances",{}), repairs=result["localRepairs"])


def directory_fixture():
    """Offline fixture for responsive composition and deterministic repairs."""
    from unittest.mock import patch
    brief, names = CASES["team"]
    library = {name:LIBRARY[name] for name in names}
    raw = dict(name="Directory",contract=dict(code="""```tsx
export function Directory(){
 return <main style={{color:"var(--ink)"}}>
   <TeamHeader title="People"/><input placeholder="Search people"/>
   <div className="grid grid-cols-1 md:grid-cols-2">
     <section>Jordan <StatusBadge/></section><section>Alex <StatusBadge/></section>
   </div></main>
}
```""",regions=[dict(name="TeamHeader")]),instanceProps={"StatusBadge":[dict(label="Active"),dict(label="Away")]})
    with patch.object(ai,"resolve_provider",return_value=("fixture","fixture","fixture")), \
            patch.object(ai,"_call_llm_with_retry",return_value=raw):
        return ai.generate("page",brief,library=library,required=names,
                           prop_schemas={k:props_for(k,v) for k,v in library.items()})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace",required=True)
    parser.add_argument("--live",action="store_true",required=True)
    parser.add_argument("cases",choices=CASES,nargs="+")
    args = parser.parse_args()
    success = True
    for case in dict.fromkeys(args.cases):
        try:
            result = evaluate(args.workspace, case)
        except ai.InstanceError as exc:
            result = dict(case=case,passed=False,error=str(exc)[:400])
        except Exception as exc:
            result = dict(case=case,passed=False,error=type(exc).__name__)
        print(json.dumps(result),flush=True)
        success &= result["passed"]
    raise SystemExit(not success)
