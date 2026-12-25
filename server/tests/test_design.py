import unittest

from app.design import design


class DesignTests(unittest.TestCase):
    def test_side_panel_keeps_the_named_buttons(self):
        result = design("Create a side panel with buttons of Overview, Projects, Deployments, Analytics, Settings")
        self.assertEqual(result["kind"], "component")
        self.assertEqual(result["name"], "Side panel")
        self.assertEqual(
            [part["name"] for part in result["contract"]["parts"]],
            ["Overview", "Projects", "Deployments", "Analytics", "Settings"],
        )
        self.assertEqual(result["contract"]["scene"]["items"], ["Overview", "Projects", "Deployments", "Analytics", "Settings"])

    def test_dropdown_lists_the_options(self):
        result = design("Custom dropdown for invoice status. Options of Draft, Open, Paid, and Void. One item selected.")
        self.assertEqual(result["kind"], "component")
        self.assertEqual(result["contract"]["scene"]["items"], ["Draft", "Open", "Paid", "Void"])
        self.assertEqual(result["contract"]["scene"]["active"], "Draft")

    def test_input_has_label_field_and_error(self):
        result = design("Text input for a work email, with a label, the field, and an error when the address is invalid.")
        names = [part["name"] for part in result["contract"]["parts"]]
        self.assertEqual(result["name"], "Work email")
        self.assertIn("Label", names)
        self.assertIn("Field", names)
        self.assertIn("Error", names)
        self.assertIn("invalid", result["contract"]["states"])

    def test_card_uses_the_facts_and_the_pay_action(self):
        result = design("Quiet billing card for an overdue invoice. Show the amount, the due date, and a single pay action.")
        self.assertEqual(result["kind"], "component")
        self.assertEqual([part["name"] for part in result["contract"]["parts"]], ["Amount", "Due date", "Pay"])
        self.assertEqual(result["contract"]["scene"]["items"], ["Pay"])

    def test_login_page_names_its_regions(self):
        result = design("Login page with an email field, a password field, and a sign in button.")
        self.assertEqual(result["kind"], "page")
        self.assertEqual(
            [(region["name"], region["component"]) for region in result["contract"]["regions"]],
            [("Email", "Email field"), ("Password", "Password field"), ("Sign in", "Sign in button")],
        )
        saved = [piece["name"] for piece in result["components"]]
        self.assertEqual(saved, ["Email field", "Password field", "Sign in button"])

    def test_signup_omits_the_rejected_checkbox(self):
        result = design("Signup form for a design critique tool. Name, work email, and role. No marketing checkbox.")
        names = [part["name"] for part in result["contract"]["parts"]]
        self.assertEqual(names, ["Name", "Work email", "Role"])

    def test_revision_adds_a_phone_field(self):
        first = design("Signup form for a design critique tool. Name, work email, and role. No marketing checkbox.")
        revised = design(first["description"], "Add a phone number too")
        names = [part["name"] for part in revised["contract"]["parts"]]
        self.assertEqual(names, ["Name", "Work email", "Role", "Phone number"])

    def test_description_is_the_brief(self):
        brief = "Custom dropdown for invoice status. Options of Draft, Open, Paid, and Void."
        result = design(brief)
        self.assertEqual(result["description"], brief)

    def test_navbar_keeps_named_links(self):
        result = design("Navigation bar with Home, Pricing, Docs, and Sign in.")
        self.assertEqual(result["kind"], "component")
        self.assertEqual(result["name"], "Navigation bar")
        self.assertEqual(result["contract"]["scene"]["type"], "navbar")
        self.assertEqual(result["contract"]["scene"]["items"], ["Home", "Pricing", "Docs", "Sign in"])

    def test_chained_revisions_preserve_prior_edits_and_support_removal(self):
        first = design("Signup form for a design critique tool. Name, work email, and role. No marketing checkbox.")
        second = design(first["description"], "Add a phone number too", first)
        third = design(second["description"], "Add a company field", second)
        names = [part["name"] for part in third["contract"]["parts"]]
        self.assertEqual(names, ["Name", "Work email", "Role", "Phone number", "Company"])
        fourth = design(third["description"], "Remove the role field", third)
        names_after_drop = [part["name"] for part in fourth["contract"]["parts"]]
        self.assertEqual(names_after_drop, ["Name", "Work email", "Phone number", "Company"])

    def test_natural_form_prompt_extracts_all_fields_and_submit(self):
        result = design("Create a form to gather personal information like name, email, phone number, address with a submit button")
        self.assertEqual(result["kind"], "component")
        self.assertEqual(result["name"], "Personal information")
        self.assertEqual(
            [(part["name"], part["role"]) for part in result["contract"]["parts"]],
            [
                ("Name", "field"),
                ("Email", "field"),
                ("Phone number", "field"),
                ("Address", "field"),
                ("Submit", "action"),
            ],
        )


if __name__ == "__main__":
    unittest.main()
