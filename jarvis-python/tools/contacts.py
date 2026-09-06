import json
from pathlib import Path

class ContactsRegistry:
    def __init__(self):
        self.contacts_file = Path(__file__).resolve().parent.parent / "memory" / "contacts.json"
        self.contacts = self._load_contacts()

    def _load_contacts(self) -> dict:
        if not self.contacts_file.exists():
            return {}
        try:
            with open(self.contacts_file, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def _save_contacts(self):
        self.contacts_file.parent.mkdir(parents=True, exist_ok=True)
        with open(self.contacts_file, "w", encoding="utf-8") as f:
            json.dump(self.contacts, f, indent=4)

    def resolve_contact(self, name: str) -> dict:
        """
        Fuzzy matches a contact name and returns their details if found.
        Returns empty dict if no match.
        """
        if not name:
            return {}
            
        lower_name = name.lower().strip()
        
        # Exact match
        if lower_name in self.contacts:
            return self.contacts[lower_name]
            
        # Partial match
        for key, details in self.contacts.items():
            if lower_name in key or key in lower_name:
                return details
                
        return {}

    def add_contact(self, name: str, phone: str = "", email: str = "", telegram: str = ""):
        self.contacts[name.lower()] = {
            "phone": phone,
            "email": email,
            "telegram": telegram
        }
        self._save_contacts()

# Singleton instance
contacts_registry = ContactsRegistry()
