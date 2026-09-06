import os
from dotenv import load_dotenv
from telethon.sync import TelegramClient

def main():
    # Load credentials from .env.local in the parent directory
    env_path = os.path.join(os.path.dirname(__file__), '..', '.env.local')
    load_dotenv(env_path)

    api_id = os.environ.get("TELEGRAM_API_ID")
    api_hash = os.environ.get("TELEGRAM_API_HASH")

    if not api_id or not api_hash:
        print("Error: TELEGRAM_API_ID or TELEGRAM_API_HASH is missing in .env.local")
        return

    print("Initializing Telegram Client...")
    print("If this is your first time, you will be prompted for your phone number and a login code.")
    
    session_file = os.path.join(os.path.dirname(__file__), '..', 'jarvis_telegram')
    
    with TelegramClient(session_file, int(api_id), api_hash) as client:
        print("\nSuccess! You are logged into Telegram.")
        print(f"Session file saved at: {session_file}.session")
        print("JARVIS can now send Telegram messages in the background.")

if __name__ == "__main__":
    main()
