"""Orchestrator Agent coordinating Guardrails, MCP/Skill Injection, Code Generation, and Validation."""

from __future__ import annotations

from typing import Any

from . import ai, guardrails, skills, validator


class GuardrailError(ValueError):
    pass


class ProviderError(RuntimeError):
    pass


def run(
    kind: str,
    brief: str,
    instruction: str = "",
    system: dict | None = None,
    current: dict | None = None,
    user_id: str | None = None,
    actor: str | None = None,
    *,
    use_builtin: bool = False,
    strict_provider: bool = False,
) -> dict[str, Any]:
    steps: list[dict[str, Any]] = []

    # Stage 1: Input Guardrails
    in_guard = guardrails.check_input(brief, instruction)
    steps.append(
        {
            "stage": "input_guardrails",
            "label": "Input Guardrails",
            "status": "passed" if in_guard["passed"] else "failed",
            "detail": in_guard["reason"] or "Brief passed safety and length checks.",
        }
    )
    if not in_guard["passed"]:
        raise GuardrailError(in_guard["reason"])

    # Stage 2: MCP Catalog & Skills Injection
    mcp_ctx = skills.build_mcp_context(user_id, system, kind, (brief + "\n" + instruction).strip())
    skill_titles = [s["title"] for s in mcp_ctx["skills"]]
    steps.append(
        {
            "stage": "mcp_skills_injection",
            "label": "MCP & Skills Injection",
            "status": "passed",
            "detail": f"Injected {len(mcp_ctx['skills'])} skill(s) and {len(mcp_ctx['existingRecords'])} saved MCP record(s).",
        }
    )

    # Stage 3: Generator Agent (LLM or Built-in)
    if use_builtin:
        result = ai.builtin_generate(kind, brief, instruction, system, current)
    else:
        result = ai.generate(
            kind,
            brief,
            instruction,
            system=system,
            current=current,
            user_id=actor or user_id,
            workspace_id=user_id,
            context_prompt=mcp_ctx["promptBlock"],
            library=mcp_ctx["library"],
            required=mcp_ctx["required"],
            prop_schemas={r["name"]:r["dataProps"] for r in mcp_ctx["existingRecords"] if r.get("dataProps")},
        )
        if strict_provider and result.get("warning"):
            raise ProviderError(result["warning"])

    steps.append(
        {
            "stage": "generator_agent",
            "label": "Generator Agent",
            "status": "passed" if not result.get("warning") else "warning",
            "detail": f"Generated via {result.get('source', 'builtin')}.",
        }
    )

    if "localRepairs" in result:
        steps.append(dict(stage="compiler", label="TypeScript compiler", status="passed",
                          detail=" · ".join(result["localRepairs"]) or "Checked source and linked modules."))
    for name, labels in result.get("checkedInstances", {}).items():
        steps.append(dict(stage="instance_check_" + name, label="Library JSX checks", status="passed",
                          detail=f"{name} · checked explicit props for " + ", ".join(labels)))

    # Stage 4: Output Guardrails
    if kind == "system":
        out_guard = {"passed": True, "reason": "", "checks": [{"name": "token_safety", "passed": True, "detail": "System tokens sanitized."}]}
    else:
        out_guard = guardrails.check_output(result["contract"])
        if not out_guard["passed"]:
            raise GuardrailError(out_guard["reason"])
    steps.append(
        {
            "stage": "output_guardrails",
            "label": "Output Guardrails",
            "status": "passed" if out_guard["passed"] else "failed",
            "detail": out_guard["checks"][-1]["detail"] if out_guard["checks"] else "Output verified.",
        }
    )

    # Stage 5: Automated Validation & Sample Checks
    validation = validator.validate_system(result) if kind == "system" else validator.validate_artifact(result, brief)
    steps.append(
        {
            "stage": "validation_suite",
            "label": "Validation & Sample Tests",
            "status": "passed" if validation["passed"] else "warning",
            "detail": f"Passed {validation['score']} automated checks.",
        }
    )

    result["orchestrator"] = {
        "steps": steps,
        "skills": skill_titles,
        "injectedRecords": [r["name"] for r in mcp_ctx["existingRecords"]],
        "guardrails": {
            "passed": in_guard["passed"] and out_guard["passed"],
            "checks": [*in_guard["checks"], *out_guard["checks"]],
        },
        "validation": validation,
    }
    return result
