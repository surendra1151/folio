import unittest
from unittest.mock import patch

from app import ai
from app.registry import instances


class InstanceTests(unittest.TestCase):
    signature = "export interface MetricProps { title: string; amount?: number; rising?: boolean; className?: string; onClick?: string; }"
    source = 'import { Metric } from "./Metric"; export function Page(){return <div><Metric /><Metric /></div>}'
    rows = [{"title":"Revenue","amount":100,"rising":True},{"title":"Expenses","amount":70,"rising":False}]

    def setUp(self):
        self.schemas = {"Metric":instances.props_for("Metric",self.signature)}

    def test_bind_one_result_without_extra_request(self):
        self.assertEqual(self.schemas["Metric"], {"title":"string","amount":"number?","rising":"boolean?"})
        raw = {"kind":"page","name":"Page","contract":{"code":self.source},"instanceProps":{"Metric":self.rows}}
        with patch("app.ai.resolve_provider",return_value=("gemini","demo","test")), patch(
                "app.ai._call_llm_with_retry",return_value=raw) as provider:
            result = ai.generate("page","Two metrics",prop_schemas=self.schemas)
            self.assertEqual(provider.call_count,1)
            self.assertIn("instanceProps",provider.call_args.args[3])
            code = result["contract"]["code"]
            self.assertIn('title={"Revenue"} amount={100} rising={true}',code)
            self.assertIn('title={"Expenses"} amount={70} rising={false}',code)

    def test_reject_incomplete_duplicate_or_unsafe_plan(self):
        for rows in [None, self.rows[:1], self.rows[:1]*2, [self.rows[0],{"title":"Other","amount":"x"}],
                     [self.rows[0],{"title":"Other","onClick":"x"}]]:
            with self.assertRaises(ValueError):
                instances.bind(self.source,self.schemas,{"Metric":rows})
        with patch("app.ai.resolve_provider",return_value=("gemini","demo","test")), patch(
                "app.ai._call_llm_with_retry",return_value={"contract":{"code":self.source}}):
            with self.assertRaises(ai.InstanceError):
                ai.generate("page","Two metrics",prop_schemas=self.schemas)

    def test_preserve_explicit_and_dynamic_props(self):
        for code in ['<Metric title="A"/><Metric title="B"/>','<Metric {...a}/><Metric {...b}/>','<Metric title={item.name}/>']:
            self.assertEqual(instances.bind(code,self.schemas,None),code)

    def test_dashboard_plan(self):
        name = "FinancialSummaryCard"
        schemas = {name: {"title":"string","amount":"number"}}
        brief = "Reuse FinancialSummaryCard for Revenue, Expenses and Net Profit."
        source = self.source.replace("<Metric /><Metric />","<Metric />"*3).replace("Metric",name)
        rows = [{"title":key,"amount":n} for key,n in zip(["Revenue","Expenses","Net Profit"],[120,70,50])]
        raw = dict(contract=dict(code=source,regions=[dict(name="Overview",component=name)]),
                   instanceProps={name:rows})
        with patch("app.ai.resolve_provider",return_value=("gemini","demo","test")), patch(
                "app.ai._call_llm_with_retry",return_value=raw) as provider:
            result = ai.generate("page",brief,prop_schemas=schemas)
            self.assertIn("Required instances",provider.call_args.args[4])
            self.assertEqual(result["checkedInstances"][name],["Revenue","Expenses","Net Profit"])
            self.assertIn('title={"Net Profit"} amount={50}',result["contract"]["code"])
            rows[2]["title"]="Revenue"
            with self.assertRaisesRegex(ai.InstanceError,"net profit"):
                ai.generate("page",brief,prop_schemas=schemas)

    def test_static_coverage(self):
        plans = instances.requested("Use Metric for Sales and Costs",self.schemas)
        self.assertFalse(instances.requested("Use Metric for a dashboard with charts and tables",self.schemas))
        for jsx in ['<Metric title="Sales"/>{/* <Metric title="Costs"/> */}',
                    '<Metric title="Sales"/><Metric title="Costs" amount="3"/>',
                    '<Metric title="Sales"/><Metric title="Costs" {...other}/>']:
            with self.assertRaises(ValueError):
                instances.verify(dict(code=self.source.replace("<Metric /><Metric />",jsx),
                                      regions=[dict(component="Metric")]),plans)
