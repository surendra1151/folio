"""Read-only checks on the source workspace's current catalog."""

def check_references(records: list[dict]) -> dict:
    components = {r["id"]: r["name"] for r in records if r["kind"] == "component"}
    issues = []
    checked = 0
    for page in records:
        if page["kind"] != "page":
            continue
        contract = page.get("contract")
        regions = contract.get("regions") if isinstance(contract, dict) else None
        if not isinstance(regions, list) or not regions:
            issues.append(dict(pageId=page["id"], reason="missing_regions"))
            continue
        for index, region in enumerate(regions):
            checked += 1
            ref = region.get("componentId") if isinstance(region, dict) else None
            if not isinstance(ref, str) or not ref:
                reason = "unlinked"
            elif ref not in components:
                reason = "missing_component"
            elif region.get("component") != components[ref]:
                reason = "name_mismatch"
            else:
                continue
            issues.append(dict(pageId=page["id"], regionIndex=index, reason=reason))
    return dict(checkedReferences=checked, issues=issues)
