# QNX Hub Companion

Use the local QNX Hub server and a trusted local C or C++ folder. Open the repository root in VS Code so paths match the folder in Hub.

1. Open a project map and choose **Connect VS Code**. Download the extension. In VS Code, choose **Extensions → … → Install from VSIX** and select the download.
2. With a source file open, run **QNX Hub: Follow Active File** in the command palette. Paste the pairing code shown in your map.
3. Use **Pop out** in the map. In desktop Chrome or Edge with Document Picture-in-Picture the window can stay above the editor. Other browsers can use a separate regular window or drag the panel within Hub.
4. Select a file, move the cursor or step to a source line in the debugger. Hub follows the active editor selection when the file matches. The map labels the selected comparison separately. It has no live connection to the QNX target.
5. Click **QNX Hub** in the status bar or run **QNX Hub: Stop Following**. Close the pairing in Hub to revoke its code.

The extension only sends two SHA-256 fingerprints (relative path and editor text), the line number and the unsaved flag to 127.0.0.1. A digest can identify known public files. Only the paired folder is in scope. Files over 1 MiB or 100,000 lines are skipped. The extension reads no debug values, does not scan your workspace, and stores no pairing. Remote and virtual workspace paths are unsupported. The local server expires inactive pairings automatically.
