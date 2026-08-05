CFA Tool - Windows portable

1. Keep cfa-tool.exe, portable.flag, README.txt, and the data folder together.
2. Run cfa-tool.exe directly. No installation is required.
3. The local SQLite database is stored under data next to the executable.
4. Add your existing local CFA notes Git repository in the app. The app never clones notes automatically.
5. Git sync runs only when you click Sync. A clean notes clone is mirrored to its remote branch with fetch + reset --hard, so rewritten/force-pushed history is supported. Local changes or untracked files stop synchronization.
6. Configure an OpenAI-compatible base URL, model, and API key under Settings to use the study assistant and daily focus.
7. Under Settings, configure an optional fixed HTTPS question-bank URL and name. The main-window question-bank tab has no address bar and connects only when you enter it. Sign in manually; CFA Tool does not store passwords, read the page, or collect page data. The system WebView manages the login session, which does not travel with the portable data folder. The remote child WebView has no Tauri capability. Switching tabs hides it and preserves page state; changing or clearing the saved URL closes it and rebuilds it on the next visit.
8. Under Settings, choose whether closing the main window exits the app or minimizes it to the system tray. Use the tray menu to restore the window or quit completely.

This package does not include private notes or API keys.
