"""Transport-independent inputs to the registry. Ownership comes from authentication."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .contracts import LIBRARIES, STYLING

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class Command(BaseModel):
    model_config = ConfigDict(strict=True)


class NewSystem(Command):
    name: Name
    library: str
    styling: str
    tokens: dict | None = None

    @model_validator(mode="after")
    def supported(self):
        if self.library not in LIBRARIES or self.styling not in STYLING:
            raise ValueError("Choose a supported library and styling template.")
        return self


class Piece(Command):
    name: Name
    description: Description | None = None
    contract: dict | None = None

    @model_validator(mode="after")
    def check_contract(self):
        contract = self.contract or {}
        for key in ("regions", "parts", "variants", "states"):
            if key in contract and not isinstance(contract[key], list):
                raise ValueError(f"{key} must be a list.")
        for region in contract.get("regions", []):
            if not isinstance(region, dict) or not all(
                isinstance(region.get(k), str) and 0 < len(region[k].strip()) <= 80
                for k in ("name", "component")
            ):
                raise ValueError("Each region needs a name and component.")
        if len(contract.get("regions", [])) > 40:
            raise ValueError("A page supports up to 40 regions.")
        return self


class SaveArtifact(Piece):
    systemId: Name | None = None
    newSystem: NewSystem | None = None
    recordId: Name | None = None
    expectedUpdatedAt: str | None = None
    createOnly: bool = False
    requestId: Name | None = None
    kind: Literal["page", "component"]
    description: Description
    components: list[Piece] = Field(default_factory=list, max_length=500)

    @model_validator(mode="after")
    def check_target(self):
        if bool(self.systemId) == bool(self.newSystem):
            raise ValueError("Choose one existing or new design system.")
        if self.newSystem and self.recordId:
            raise ValueError("Existing records must stay in their original system.")
        if self.components and self.kind != "page":
            raise ValueError("Only pages accept child components.")
        if len({c.name.casefold() for c in self.components}) != len(self.components):
            raise ValueError("Child component names must be unique.")
        return self
