export interface JarvisAction {
  type: "open_app" | "create_file" | "delete_file" | "read_file" | "list_files" | "search_file" | "move_file" | "run_process" | "stop_process" | "search_web" | "send_message" | "update_memory" | "install_app" | "uninstall_app" | "browser_navigate" | "browser_click" | "browser_fill" | "browser_press_key" | "youtube_play" | "spotify_play" | "add_reminder" | "add_recurring" | "list_reminders" | "cancel_reminder" | "control_system" | "focus_window" | "minimize_window" | "maximize_window" | "close_window" | "snap_left" | "snap_right" | "split_screen" | "list_windows" | "analyze_screen" | "click_at" | "click_element" | "type_text" | "press_key" | "hotkey" | "scroll" | "run_command";
  payload: {
    appId?: string;
    url?: string;
    query?: string;
    filename?: string;
    content?: string;
    processName?: string;
    recipient?: string;
    message?: string;
    summary?: string;
    memoryKey?: string;
    memoryValue?: string;
    action?: string;
    title?: string;
    title1?: string;
    title2?: string;
    description?: string;
    selector?: string;
    text?: string;
    key?: string;
    keys?: string[];
    x?: number;
    y?: number;
    normalized?: boolean;
    press_enter?: boolean;
    clicks?: number;
    time?: string;
    cron?: string;
    job_id?: string;
    instruction?: string;
    source?: string;
    destination?: string;
    directory?: string;
    save_path?: string;
    command?: string;
  };
}

export interface UserMemory {
  user_name?: string;
  theme_color?: string;
  assistant_pitch?: string;
  assistant_rate?: string;
  last_topic?: string;
  accent?: string;
  security_shield?: string;
  workflow_preference?: string;
  [key: string]: string | undefined;
}
