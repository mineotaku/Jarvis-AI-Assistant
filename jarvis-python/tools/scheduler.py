import uuid
import datetime


from memory.store import save_reminder, load_active_reminders, delete_reminder, save_conversation, init_db

try:
    from apscheduler.schedulers.background import BackgroundScheduler
    from apscheduler.triggers.cron import CronTrigger
    from apscheduler.triggers.date import DateTrigger
except ImportError:
    BackgroundScheduler = None

broadcast_callback = None

def set_broadcast_callback(fn):
    global broadcast_callback
    broadcast_callback = fn

class JarvisScheduler:
    def __init__(self):
        init_db()  # Ensure database tables exist
        self.scheduler = None
        if BackgroundScheduler:
            self.scheduler = BackgroundScheduler()
            self.scheduler.start()
            self.load_and_reschedule()

    def load_and_reschedule(self):
        """Loads all active reminders from database and schedules them"""
        if not self.scheduler:
            return
        
        try:
            active_list = load_active_reminders()
            for item in active_list:
                job_id = item["id"]
                message = item["message"]
                trigger_time_str = item.get("trigger_time")
                cron_expr = item.get("cron_expr")

                try:
                    if trigger_time_str:
                        trigger_time = datetime.datetime.fromisoformat(trigger_time_str)
                        # Only schedule if trigger time is in the future
                        if trigger_time > datetime.datetime.now():
                            self.scheduler.add_job(
                                id=job_id,
                                func=self.trigger_reminder,
                                args=[job_id, message],
                                trigger=DateTrigger(run_date=trigger_time)
                            )
                    elif cron_expr:
                        # Schedule cron job
                        # Standard cron format: minute hour day month day-of-week
                        parts = cron_expr.split()
                        if len(parts) >= 5:
                            self.scheduler.add_job(
                                id=job_id,
                                func=self.trigger_reminder,
                                args=[job_id, message],
                                trigger=CronTrigger(
                                    minute=parts[0],
                                    hour=parts[1],
                                    day=parts[2],
                                    month=parts[3],
                                    day_of_week=parts[4]
                                )
                            )
                except Exception as e:
                    print(f"[SCHEDULER] Rescheduling job {job_id} failed: {e}")
        except Exception as e:
            print(f"[SCHEDULER] Loading active reminders failed: {e}")

    def trigger_reminder(self, job_id, message):
        """Fires when reminder triggers"""
        print(f"[REMINDER TRIGGERED] ID: {job_id} - MESSAGE: {message}")
        
        # Save directly to conversation store so the user sees it in their log history
        save_conversation("assistant", f"[REMINDER ALERT] Sir, this is your scheduled reminder: {message}")
        
        try:
            if broadcast_callback:
                broadcast_callback(message)
        except Exception as e:
            print(f"[REMINDER ALERT ERROR] {e}")
        
        # Optionally delete one-shot reminders from active state after execution
        try:
            active_list = load_active_reminders()
            for item in active_list:
                if item["id"] == job_id and item.get("trigger_time"):
                    # Delete one-shot
                    delete_reminder(job_id)
        except Exception:
            pass

    def add_reminder(self, message, time_str):
        """Adds a one-shot reminder at a specific ISO format datetime string or relative offset"""
        if not self.scheduler:
            return False, "Scheduler not initialized. apscheduler package may be missing — run: pip install apscheduler"

        try:
            # Check for relative offsets like "in 10 seconds" or "5 minutes"
            import re
            match = re.match(r"(?:in\s+)?(\d+)\s*(second|sec|minute|min|hour|hr|day|wk|week)s?", time_str.lower().strip())
            if match:
                val = int(match.group(1))
                unit = match.group(2)
                if unit.startswith("sec"):
                    delta = datetime.timedelta(seconds=val)
                elif unit.startswith("min"):
                    delta = datetime.timedelta(minutes=val)
                elif unit.startswith("hour") or unit.startswith("hr"):
                    delta = datetime.timedelta(hours=val)
                elif unit.startswith("day"):
                    delta = datetime.timedelta(days=val)
                elif unit.startswith("wk") or unit.startswith("week"):
                    delta = datetime.timedelta(weeks=val)
                trigger_time = datetime.datetime.now() + delta
                # Convert back to ISO string for database persistence
                time_str = trigger_time.isoformat()
            else:
                trigger_time = datetime.datetime.fromisoformat(time_str)

            if trigger_time < datetime.datetime.now():
                return False, "Trigger time must be in the future."
            
            job_id = str(uuid.uuid4())[:8]
            save_reminder(job_id, message, time_str, None)
            
            self.scheduler.add_job(
                id=job_id,
                func=self.trigger_reminder,
                args=[job_id, message],
                trigger=DateTrigger(run_date=trigger_time)
            )
            return True, f"Reminder scheduled successfully for {time_str} (ID: {job_id})"
        except Exception as e:
            return False, f"Failed to schedule reminder: {e}"

    def add_recurring(self, message, cron_expr):
        """Adds a recurring cron job reminder"""
        if not self.scheduler:
            return False, "Scheduler not initialized."

        try:
            job_id = str(uuid.uuid4())[:8]
            save_reminder(job_id, message, None, cron_expr)
            
            parts = cron_expr.split()
            self.scheduler.add_job(
                id=job_id,
                func=self.trigger_reminder,
                args=[job_id, message],
                trigger=CronTrigger(
                    minute=parts[0],
                    hour=parts[1],
                    day=parts[2],
                    month=parts[3],
                    day_of_week=parts[4]
                )
            )
            return True, f"Recurring reminder scheduled successfully with cron '{cron_expr}' (ID: {job_id})"
        except Exception as e:
            return False, f"Failed to schedule recurring reminder: {e}"

    def list_reminders(self):
        """Returns all scheduled active reminders"""
        try:
            return load_active_reminders()
        except Exception as e:
            print(f"[SCHEDULER] Listing reminders failed: {e}")
            return []

    def cancel_reminder(self, job_id):
        """Cancels a reminder by ID"""
        if not self.scheduler:
            return False, "Scheduler not initialized."
        
        try:
            delete_reminder(job_id)
            try:
                if self.scheduler.get_job(job_id):
                    self.scheduler.remove_job(job_id)
            except Exception:
                pass  # Job may already be removed
            return True, f"Reminder job {job_id} cancelled."
        except Exception as e:
            return False, f"Failed to cancel job: {e}"

# Global instance
scheduler = JarvisScheduler()
