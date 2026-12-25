"""Registry policies shared by REST and MCP. No request or transport objects."""

import hashlib
import json

from pydantic import ValidationError

from . import reuse
from .contracts import clean_contract
from .commands import SaveArtifact
from .repository import Conflict, NotFound, transaction


def parse_save(payload: dict) -> SaveArtifact:
    try:
        return SaveArtifact.model_validate(payload)
    except ValidationError as exc:
        error = exc.errors()[0]
        field = ".".join(map(str, error["loc"]))
        message = error["msg"].removeprefix("Value error, ")
        raise ValueError(f"{field}: {message}" if field else message) from exc


def save(owner: str, command: SaveArtifact) -> dict:
    if command.requestId:
        fingerprint = hashlib.sha256(json.dumps(command.model_dump(exclude={"createOnly"} if not command.createOnly else set()), sort_keys=True).encode()).hexdigest()
    with transaction(owner) as registry:
        if command.requestId:
            replay = registry.replay(command.requestId, fingerprint)
            if replay:
                return replay
        target = command.systemId
        if command.newSystem:
            target = registry.create_system(**command.newSystem.model_dump())
        records = registry.open_system(target)
        match = records.matching(command.kind, {command.name}).get(command.name.casefold())
        if command.createOnly and command.kind == "component":
            if any(reuse.key(r["name"]) == reuse.key(command.name) for r in records.component_index()):
                raise Conflict("A matching component already exists. Open the saved component to edit it.")
        if command.createOnly and (match or command.recordId):
            raise Conflict("This name already exists. Open the saved record to edit it.")
        record_id = command.recordId or match
        previous = records.get(record_id) if record_id else None
        if previous and (previous["kind"] != command.kind or (match and match != record_id)):
            raise Conflict("The name or kind conflicts with an existing record.")
        if command.expectedUpdatedAt is not None and (
            not previous or previous["updatedAt"] != command.expectedUpdatedAt
        ):
            raise Conflict("This record has changed. Reload it before saving.")

        contract = (previous["contract"] if previous and command.contract is None
                    else clean_contract(command.kind, command.contract))
        children = []
        if command.kind == "page":
            rows = records.component_index()
            for region in contract["regions"]:
                linked = reuse.resolve(rows, region["component"], region.get("componentId"))
                if region.get("componentId") and not linked:
                    raise Conflict("A linked component is unavailable in this system. Review the page again.")
                if linked and command.createOnly:
                    issue = reuse.code_issue(contract.get("code",""),linked["name"])
                    if issue:
                        raise Conflict(issue)
            for child in command.components:
                found = reuse.resolve(rows, child.name)
                if not found:
                    child_id = records.write("component", child.name, child.description or command.description,
                                             clean_contract("component", child.contract))
                    found = {"id": child_id, "name": child.name}
                    rows.append(found)
                children.append(records.get(found["id"]))
            for region in contract["regions"]:
                found = reuse.resolve(rows, region["component"], region.get("componentId"))
                if not found:
                    raise ValueError("Missing components in this system: " + region["component"])
                region.update(componentId=found["id"], component=found["name"])

        saved_id = records.write(command.kind, command.name, command.description, contract, existing=record_id)
        records.touch()
        result = {"record": records.get(saved_id), "components": children}
        if command.requestId:
            registry.remember(command.requestId, fingerprint, result)
        return result
