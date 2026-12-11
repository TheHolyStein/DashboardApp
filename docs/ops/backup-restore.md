# Backup and restore

The dashboard backs itself up every night at 03:30 (plus a random delay of up to 15 minutes). This page explains what is saved, how to send a copy to the NAS, and how to restore. Written against the scripts in `deploy/backup/`; the restore drill on the real device has not been done yet (see the end).

## What a backup is

One file per night in `/var/lib/dashboard/backups`: `dash-<UTC date and time>.tar.zst`. It holds a checked copy of the database (`dashboard.sqlite`, made while the dashboard keeps running) and the `blobs` folder (images and files that modules saved).

The backup checks its own database copy (`PRAGMA integrity_check`) before it counts. The file is written under a temporary name (starting with a dot) and renamed at the end, so a half-written file is never taken for a backup.

Local retention: the newest backup of each of the 7 newest days that have one, plus the newest of each of the 4 newest weeks that have one. This counts the backups that exist, not the calendar, so a long pause or a wrong clock cannot delete good backups; the backup just made and the newest are never deleted. If the local backup fails, nothing is deleted. If only the copy to the NAS fails, the local backup is kept and local retention still runs (a long NAS outage must not fill the disk); the NAS side is then left alone. On the NAS, copies older than 30 days are removed, but the newest 7 stay whatever their age.

The backups folder also holds files named `pre-...sqlite` and `pre-...rev`. They belong to the installer (the backup before an update). The nightly backup never touches them.

### The secret key is NOT in the backup

`/etc/dashboard/secret.key` is deliberately left out, so that a stolen backup does not contain the key to its own secrets. Consequences:

1. Store a copy of `secret.key` somewhere else, for example in your password manager (it is 32 random bytes; `sudo base64 /etc/dashboard/secret.key` prints it as text, and `base64 -d` turns it back). Do this once, today.
2. Passwords and tokens that modules and settings saved (API keys, mail passwords, and so on) are encrypted with that key. After a restore on a box with a different key they cannot be read; you would enter them again. User passwords and the rest of the data are not affected.
3. Restoring on the same box, where `/etc/dashboard/secret.key` is still there, needs nothing extra.

## Is it running?

```
systemctl list-timers dashboard-backup.timer
sudo /opt/dashboard/deploy/doctor.sh
```

"Last backup" is OK when the newest backup is under 26 hours old. Run one by hand at any time:

```
sudo -u dashboard /opt/dashboard/deploy/backup/backup.sh
```

If a backup fails, every admin gets a critical notification in the dashboard (once per day, even if it keeps failing). The server does not push it live; it appears the next time the page loads or reconnects. Details: `journalctl -u dashboard-backup.service -n 50`.

## Copy to the NAS (optional)

Without the file below, backups stay on the box only. A disk failure would take them with it, so a second copy is recommended.

Everything that leaves the box is encrypted with [age](https://age-encryption.org). The box only holds the public key; whoever has the private key file can decrypt. A target without an age key is refused: nothing leaves the box unencrypted.

### 1. Make an age key pair (on your PC, not on the Futro)

```
age-keygen -o dashboard-backup.key
```

It prints `Public key: age1...`. Keep `dashboard-backup.key` (the private part) in your password manager and on your PC. Do not put it on the Futro or the NAS.

### 2. Write `/etc/dashboard/backup.env`

Start from `/opt/dashboard/deploy/backup/backup.env.example`:

```
sudo install -m 0640 -o root -g dashboard /opt/dashboard/deploy/backup/backup.env.example /etc/dashboard/backup.env
sudoedit /etc/dashboard/backup.env
```

The file is plain `KEY=value` lines (nothing in it is run as a command):

| Key | Meaning |
|---|---|
| `BACKUP_TARGET` | `rsync` (over SSH to the NAS) or `path` (a mounted folder). Leave the line out for local backups only. |
| `BACKUP_AGE_RECIPIENT` | the `age1...` public key from step 1. Required when a target is set. |
| `BACKUP_RSYNC_DEST` | target `rsync`: `user@host:folder/` |
| `BACKUP_SSH_KEY` | target `rsync`: the SSH private key, for example `/etc/dashboard/backup_key` |
| `BACKUP_KNOWN_HOSTS` | target `rsync`: a file with the NAS host key, for example `/etc/dashboard/backup_known_hosts` |
| `BACKUP_MOUNT_PATH` | target `path`: the mounted folder, for example `/mnt/nas/dashboard` |

### 3a. Target `rsync` over SSH

Make a dedicated SSH key without a passphrase (the nightly job cannot type one). The private key belongs to `dashboard` with mode 0600, because `ssh` refuses keys that other users can read:

```
sudo ssh-keygen -t ed25519 -N '' -C dashboard-backup -f /root/backup_key
sudo install -m 0600 -o dashboard -g dashboard /root/backup_key /etc/dashboard/backup_key
sudo cat /root/backup_key.pub
sudo rm /root/backup_key /root/backup_key.pub
```

The `cat` line prints the public key (one line starting with `ssh-ed25519`). Copy it for the NAS (next step) before the `rm` line removes the files; the private half stays only in `/etc/dashboard/backup_key`. Run the four lines one at a time.

Give your rsync destination a folder: `BACKUP_RSYNC_DEST=user@host:folder/` (a missing trailing slash is added for you; an empty folder name is refused).

On the NAS, create a user for this (for example `dashboard-backup`) that may only use rsync, in a folder of its own. How depends on the NAS. On a Debian-like NAS the best way is a forced command in that user's `~/.ssh/authorized_keys`, for example:

```
restrict,command="rrsync /srv/dashboard-backups" ssh-ed25519 AAAA... dashboard-backup
```

`rrsync` comes with the `rsync` package (`/usr/share/doc/rsync/scripts/rrsync` on Debian, or the `rrsync` command). It allows rsync into that folder and nothing else.

Record the NAS host key, and check the fingerprint it prints against the NAS before you trust it:

```
ssh-keyscan -t ed25519 nas.example | sudo tee /etc/dashboard/backup_known_hosts
ssh-keygen -lf /etc/dashboard/backup_known_hosts
sudo chown root:dashboard /etc/dashboard/backup_known_hosts && sudo chmod 0640 /etc/dashboard/backup_known_hosts
```

The job connects with `BatchMode=yes` and `StrictHostKeyChecking=yes` against exactly that file: if the NAS key ever changes the copy fails (and you are told) instead of connecting to a stranger.

Remote cleanup (30 days) works with an rsync-only account: the job syncs an empty folder with `--delete` and include rules that name only expired files that match `dash-<time>.tar.zst.age`; everything else in the folder is never listed for deletion, and the newest copy is never deleted. This needs the NAS user to be allowed `--delete`; the plain `rrsync` command allows it (do not add `-ro`/`-wo`).

### 3b. Target `path` (NAS mounted on the Futro)

Set `BACKUP_TARGET=path` and `BACKUP_MOUNT_PATH=/mnt/nas/dashboard`. Mount the share there (fstab, `nofail`), and then create a marker file ON the share, once:

```
sudo touch /mnt/nas/dashboard/.dashboard-backup-target
```

The job copies only when that marker exists and the folder is on a different file system than `/var/lib/dashboard`. If the NAS is not mounted, the folder is a plain directory without the marker (and on the local disk), and the job fails with a notice instead of filling the local disk. (A plain `mountpoint` check cannot be used: inside the backup's sandbox every writable folder looks like a mount point.)

The backup runs in a sandbox that can write only to `/var/lib/dashboard`. `install.sh` reads `backup.env` and writes a drop-in `/etc/systemd/system/dashboard-backup.service.d/mount.conf` that adds your folder (`ReadWritePaths=-<folder>`; the dash lets the unit start, and the local backup run, even when the folder is missing). After you change `BACKUP_MOUNT_PATH`, run `sudo /opt/dashboard/deploy/install.sh` once more. If `backup.env` is invalid, `install.sh` warns and keeps the existing drop-in. Or write the drop-in by hand:

```
[Service]
ReadWritePaths=-/mnt/nas/dashboard
```

then `sudo systemctl daemon-reload`.

### 4. Try it

```
sudo -u dashboard /opt/dashboard/deploy/backup/backup.sh
```

Expected: `backup finished`, a new `dash-....tar.zst` locally and a `dash-....tar.zst.age` on the NAS. If the copy fails, the local backup stays, the command exits with an error and the admins get a notification.

## Restore

A restore puts the data back as of the backup. Everything written since is gone. The current data is not deleted: it is moved to `/var/lib/dashboard-pre-restore-<time>/` (next to the data folder, owned by root, so the dashboard user cannot reach it).

1. Pick the archive: `sudo ls -lh /var/lib/dashboard/backups` (the newest `dash-....tar.zst`), or the `.tar.zst.age` file from the NAS copied to the box (for a new box this is the only source; install the dashboard first with `install.sh`).
2. Restore. For a local `.tar.zst`:

   ```
   sudo /opt/dashboard/deploy/backup/restore.sh /var/lib/dashboard/backups/dash-20261210T033012Z.tar.zst
   ```

   For an NAS copy (encrypted), name the private age key from step 1 (copy it over temporarily and delete it afterwards):

   ```
   sudo /opt/dashboard/deploy/backup/restore.sh --identity /root/dashboard-backup.key /root/dash-20261210T033012Z.tar.zst.age
   ```

The script first unpacks and checks everything without touching the dashboard: archive readable, no absolute paths, `..` or links in it, no `secret.key`, database passes `integrity_check`. A problem stops it with a message and changes nothing. Only then does it stop the service, move the current data aside, put the restored files in place, start the service (new database migrations run when it starts) and wait for the health check.

3. If the health check fails the script prints the exact commands to go back to the previous data. Run them one line at a time.
4. After a good restore, run `sudo /opt/dashboard/deploy/doctor.sh`, and delete `/var/lib/dashboard-pre-restore-<time>` when you are sure you do not need it.

If this is a new box with a different `secret.key`, put your stored copy in `/etc/dashboard/secret.key` (owner `root`, group `dashboard`, mode `0640`, exactly 32 bytes) before you restore, so saved secrets stay readable.

## Restore drill

A backup nobody has tried to restore is a hope, not a backup. Do the drill once on a spare copy or VM: back up, copy to the NAS, wipe the data folder, restore from the NAS copy using only this page, and fix this page where it was unclear. The drill has not been done yet; record the date in `docs/ops/baseline.md` when it has.
