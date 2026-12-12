# Attachment storage

Open **Database Tools → Attachments** or double-click an Attachment cell and choose **Storage setup**. The choice applies to new uploads in the current browser workspace and database. Changing it leaves existing files in place.

- **Server** stores encrypted files in the project's `uploads/` directory. This is the default. The PHP worker needs write access. Deny direct HTTP access to this directory and disable script execution there.
- **Google Drive** and **Microsoft OneDrive** use **Connect account**. Sign in, open the destination folder and choose **Save location**. Use **Up** to return to a parent. The drive root is also available.
- **Amazon S3** uses an existing bucket, AWS region, access key ID and secret. Enter a folder prefix such as `database/receipts`, or leave it empty for the bucket root. The setup checks listing access. The first upload creates the prefix. Grant ListBucket for the chosen prefix and GetObject and PutObject on its objects. Use a dedicated restricted key. Temporary session tokens and custom S3 endpoints are unsupported.

## Demo servers

Set `ALLOW_SERVER_ATTACHMENTS=false` in `.env` to disable new server attachments across all workspaces, including those previously configured for Server. The default is `true`. Existing downloads still work. Users must configure cloud storage before adding files. Cloud uploads still pass through PHP temporary storage, and encrypted settings and file lists remain in `uploads/`. This setting does not affect database imports.

## Configure drive sign-in

Serve the application over HTTPS. For local development use an OAuth-compatible localhost address. Set environment variables in the PHP server process, outside the public directory. Restart PHP after changing them.

| Variable | Value |
| --- | --- |
| ACACIA_ATTACHMENT_REDIRECT_URI | Full URL of the callback, e.g. `https://app.example.org/api/attachments.php` |
| ACACIA_GOOGLE_CLIENT_ID | Google web application client ID |
| ACACIA_GOOGLE_CLIENT_SECRET | Google web application client secret |
| ACACIA_ONEDRIVE_CLIENT_ID | Microsoft Entra application ID |
| ACACIA_ONEDRIVE_CLIENT_SECRET | Microsoft client secret value |

Register the identical redirect URI as a Web callback at each provider. Enable the Google Drive API and configure [Google web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server). The folder browser uses the full Drive scope, which may require Google verification. For Microsoft, register a [web application using the authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) for personal and organizational accounts. Grant delegated Files.ReadWrite and offline_access. The selected folder is an upload destination, not a provider permission boundary. Use a dedicated account where appropriate.

## Use and retention

Double-click an empty cell, select files, click **OK**, then save the record. The limit is 20 files, 5 MiB each and 10 MiB total, subject to PHP upload and request limits. Click a single file to open images, PDFs or plain text in a new tab. Other types download. Click a file count to browse multiple files. Use **…** to add, download or remove. Removal detaches the link. It does not delete the file. Uploads happen before record save, so abandoned or failed edits can leave unreferenced files.

New Attachment fields use VARCHAR(255) containing a relative application link. The link resolves to a file or file list through the application's workspace headers. It is not a public URL. Native BLOB types remain available in the SQL type list. Existing embedded bundles remain readable and convert to files when saved through the dialog. Old LONGTEXT columns retain their physical type to avoid truncating other records.

**Back up the entire uploads directory and preserve the original browser workspace.** The encrypted file lists, settings and cloud account credentials live there even for cloud files. Decryption requires the original browser workspace key and database identity. Clearing browser storage, changing the MySQL connection identity, importing a database as a new file or copying the database alone will break access. The project does not yet support sharing attachments across workspaces. Treat the browser profile as a credential. Reconnect the same account to renew expired access. Revoke unused credentials with the provider.
