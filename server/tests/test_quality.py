import unittest
from unittest.mock import patch

from app import ai, benchmark, discovery, quality
from app.registry import instances


class QualityTests(unittest.TestCase):
    def test_wrong_types_and_missing_component(self):
        contract = dict(code='export function Page(){return <TeamHeader title={42}/>}',regions=[])
        with self.assertRaisesRegex(ValueError,"TS2322"):
            quality.compile_artifact(contract,{"TeamHeader":benchmark.LIBRARY["TeamHeader"]},["TeamHeader"])
        with self.assertRaisesRegex(ValueError,"Missing JSX"):
            quality.compile_artifact(dict(code='export function Page(){return <main/>}',regions=[]),
                                     {"TeamHeader":benchmark.LIBRARY["TeamHeader"]},["TeamHeader"])

    def test_arithmetic(self):
        plans = instances.requested(benchmark.CASES["finance"][0],{
            "FinancialSummaryCard":{"title":"string","amount":"string"}})
        page = """import {FinancialSummaryCard} from './FinancialSummaryCard'
        export function Page(){return <main><FinancialSummaryCard title="Revenue" amount="$1,200.01"/>
          <FinancialSummaryCard title="Expenses" amount="$100.02"/>
          <FinancialSummaryCard title="Net Profit" amount="$1,100.00"/></main>}"""
        contract = dict(code=page,regions=[dict(component="FinancialSummaryCard")])
        with self.assertRaisesRegex(ValueError,"Net profit"):
            instances.verify(contract,plans)
        contract["code"]=page.replace("1,100.00","1,099.99")
        instances.verify(contract,plans)

    def test_semantic_retrieval_only_in_generation(self):
        rows = [dict(name="FinancialSummaryCard",id="c",kind="component",description="")]
        with patch.object(discovery,"metadata",return_value=rows):
            self.assertFalse(discovery.search("owner","system","KPI"))
            self.assertEqual(discovery.search("owner","system","KPI",related=True)[0]["id"],"c")

    def test_team_repair(self):
        from app.benchmark import directory_fixture
        result = directory_fixture()
        self.assertEqual(result["checkedInstances"],{"StatusBadge":["Active","Away"]})
        self.assertEqual(len(result["contract"]["regions"]),2)
        self.assertIn("var(--folio-ink)",result["contract"]["code"])
        self.assertIn('import {TeamHeader}',result["contract"]["code"])
        self.assertIn("Removed Markdown code fences",result["localRepairs"])

    def test_single_attempt(self):
        with patch("app.plans.provider_for_generation",return_value=("gemini","demo","test")), \
                patch.object(ai,"_call_llm",side_effect=TimeoutError) as provider:
            self.assertFalse(benchmark.evaluate("test","form")["passed"])
            provider.assert_called_once()

    def test_fill_missing_labels_without_making_up_amounts(self):
        schema={"Metric":{"title":"string","amount":"number"}}
        plans=instances.requested("Reuse Metric showing Sales and Costs with filters",schema)
        code="<Metric/><Metric/>"
        result=instances.bind(code,schema,{"Metric":[{"amount":8},{"amount":6}]},plans)
        self.assertIn('amount={8} title={"Sales"}',result)
        self.assertIn('amount={6} title={"Costs"}',result)
        with self.assertRaises(ValueError):
            instances.bind(code,schema,None,plans)
