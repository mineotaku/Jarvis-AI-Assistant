import os
import imaplib
import smtplib
from email import policy
from email.parser import BytesHeaderParser
from email.message import EmailMessage
import mimetypes

def inbox_briefing():
    address = os.getenv("GMAIL_ADDRESS")
    password = os.getenv("GMAIL_APP_PASSWORD")
    if not address or not password:
        return {"status": "unconfigured", "message": "Set GMAIL_ADDRESS and GMAIL_APP_PASSWORD in .env.local and restart Jarvis to enable inbox updates."}
    try:
        with imaplib.IMAP4_SSL("imap.gmail.com", timeout=10) as inbox:
            inbox.login(address, password)
            if inbox.select("INBOX", readonly=True)[0] != "OK":
                raise imaplib.IMAP4.error("Inbox selection failed")
            status, data = inbox.uid("search", None, "UNSEEN")
            if status != "OK":
                raise imaplib.IMAP4.error("Unread search failed")
            unread = data[0].split()
            headings = []
            for uid in reversed(unread[-3:]):
                status, parts = inbox.uid("fetch", uid, "(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)])")
                if status != "OK":
                    continue
                for part in parts:
                    if isinstance(part, tuple) and isinstance(part[1], bytes):
                        header = BytesHeaderParser(policy=policy.default).parsebytes(part[1])
                        headings.append(f"{header.get('From', 'Unknown sender')}: {header.get('Subject', '(no subject)')}")
                        break
            message = f"You have {len(unread)} unread emails." if unread else "Your inbox has no unread emails."
            return {"status": "ok", "unread": len(unread), "message": message, "latest": headings}
    except (imaplib.IMAP4.error, OSError, EOFError):
        return {"status": "error", "message": "Inbox check failed. Check your connection and Gmail app password."}


def send_email(to_address: str, subject: str, body: str, attachment_paths: list[str] = None) -> tuple[bool, str]:
    """Send an email using SMTP."""
    gmail_address = os.environ.get("GMAIL_ADDRESS")
    gmail_password = os.environ.get("GMAIL_APP_PASSWORD")

    if not gmail_address or not gmail_password:
        return False, "GMAIL_ADDRESS or GMAIL_APP_PASSWORD missing in .env.local"

    msg = EmailMessage()
    msg['Subject'] = subject
    msg['From'] = gmail_address
    msg['To'] = to_address
    msg.set_content(body)

    if attachment_paths:
        for filepath in attachment_paths:
            if not os.path.exists(filepath):
                return False, f"Attachment not found: {filepath}"
            ctype, encoding = mimetypes.guess_type(filepath)
            if ctype is None or encoding is not None:
                ctype = 'application/octet-stream'
            maintype, subtype = ctype.split('/', 1)
            with open(filepath, 'rb') as fp:
                msg.add_attachment(fp.read(), maintype=maintype, subtype=subtype, filename=os.path.basename(filepath))

    try:
        # Connect to Gmail SMTP server
        with smtplib.SMTP_SSL('smtp.gmail.com', 465) as smtp:
            smtp.login(gmail_address, gmail_password)
            smtp.send_message(msg)
        return True, f"Email sent successfully to {to_address}."
    except Exception as e:
        return False, f"Failed to send email: {e}"


def send_whatsapp(phone_number: str, message: str, attachment_paths: list[str] = None) -> tuple[bool, str]:
    """Send a WhatsApp message using pywhatkit."""
    try:
        import pywhatkit
    except ImportError:
        return False, "pywhatkit package not installed."

    if not phone_number.startswith('+'):
        return False, "Phone number must include country code (e.g., +1234567890)"

    try:
        if attachment_paths and len(attachment_paths) > 0:
            # pywhatkit supports sendwhats_image but only for a single image.
            filepath = attachment_paths[0]
            if not os.path.exists(filepath):
                return False, f"Attachment not found: {filepath}"
            # sendwhats_image will open browser and send
            pywhatkit.sendwhats_image(phone_number, filepath, message, wait_time=15, tab_close=True, close_time=5)
            msg_desc = "Image message sent"
        else:
            # Just send text message instantly using sendwhatmsg_instantly
            pywhatkit.sendwhatmsg_instantly(phone_number, message, wait_time=15, tab_close=True, close_time=5)
            msg_desc = "Text message sent"
            
        return True, f"WhatsApp {msg_desc} to {phone_number} successfully."
    except Exception as e:
        return False, f"Failed to send WhatsApp message: {e}"


def send_telegram(username_or_phone: str, message: str, attachment_paths: list[str] = None) -> tuple[bool, str]:
    """Send a Telegram message using telethon (synchronously handled)."""
    api_id = os.environ.get("TELEGRAM_API_ID")
    api_hash = os.environ.get("TELEGRAM_API_HASH")

    if not api_id or not api_hash:
        return False, "TELEGRAM_API_ID or TELEGRAM_API_HASH missing in .env.local"
        
    try:
        from telethon.sync import TelegramClient
    except ImportError:
        return False, "telethon package not installed."

    session_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'jarvis_telegram.session')

    try:
        # We start it synchronously for this one-shot tool
        with TelegramClient(session_file, api_id, api_hash) as client:
            client.send_message(username_or_phone, message, file=attachment_paths if attachment_paths else None)
        return True, f"Telegram message sent to {username_or_phone} successfully."
    except Exception as e:
        if "database is locked" in str(e).lower():
            return False, "Telegram session is currently locked. Try again later."
        elif "login" in str(e).lower() or "auth" in str(e).lower():
            return False, "Telegram requires initial manual login. Please run: python -c \"from telethon.sync import TelegramClient; TelegramClient('jarvis_telegram', 'API_ID', 'API_HASH').start()\""
        return False, f"Failed to send Telegram message: {e}"
