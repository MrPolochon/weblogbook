# PTFR Waiting Music

Bot Discord Python pour diffuser une playlist audio en boucle dans le salon vocal d'attente et lire deux annonces vocales en fran�ais.

## Annonces automatiques
Toutes les 2 minutes, le bot interrompt bri�vement la musique, diffuse les deux annonces, puis reprend la musique :
1. � Merci de patienter. L'attente est estim�e � cinq minutes avant votre prise en charge. �
2. � L'administration a le plaisir de vous offrir un service efficace et rapide, au service de notre client�le. �

La voix fran�aise est g�n�r�e automatiquement au premier d�marrage avec Edge TTS. Le VPS doit donc avoir acc�s � Internet lors de cette g�n�ration. Les fichiers sont ensuite conserv�s dans `annonces/`.

## Pr�paration Discord
1. Cr�e une application sur https://discord.com/developers/applications.
2. Dans **Bot**, cr�e le bot et copie son token (ne le partage jamais).
3. Dans **OAuth2 > URL Generator**, coche `bot` et `applications.commands`.
4. Permissions : `View Channels`, `Connect`, `Speak`, `Use Voice Activity`.
5. Invite le bot sur le serveur.
6. Active le mode d�veloppeur Discord. Clic droit sur le serveur > **Copier l'identifiant**. Fais pareil sur le salon vocal � Salle d'attente �.

## Installation sur VPS Ubuntu 22.04/24.04
Connecte-toi en SSH :

```bash
sudo apt update
sudo apt install -y python3 python3-venv python3-pip ffmpeg
```

Envoie le dossier du projet sur le VPS, par exemple dans `/opt/ptfr-waiting-music`, puis :

```bash
cd /opt/ptfr-waiting-music
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
nano .env
```

Renseigne `DISCORD_TOKEN`, `GUILD_ID` et `VOICE_CHANNEL_ID`. D�pose les fichiers audio autoris�s dans `musiques/`.

## Tester
```bash
source .venv/bin/activate
python bot.py
```
Le bot doit rejoindre le salon. Les commandes slash sont `/start`, `/pause`, `/resume`, `/skip`, `/stop`, `/nowplaying` et `/volume`.

## Lancement automatique 24h/24 avec systemd
Cr�e le service :

```bash
sudo nano /etc/systemd/system/ptfr-waiting-music.service
```

Colle (adapte l'utilisateur `ptfr` et le chemin si besoin) :

```ini
[Unit]
Description=PTFR Waiting Music Discord Bot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=ptfr
WorkingDirectory=/opt/ptfr-waiting-music
EnvironmentFile=/opt/ptfr-waiting-music/.env
ExecStart=/opt/ptfr-waiting-music/.venv/bin/python /opt/ptfr-waiting-music/bot.py
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

Puis :

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now ptfr-waiting-music
sudo systemctl status ptfr-waiting-music
```

Logs :
```bash
sudo journalctl -u ptfr-waiting-music -f
```

Red�marrer :
```bash
sudo systemctl restart ptfr-waiting-music
```

## R�glages des annonces
Dans `.env` :
- `ANNOUNCEMENT_INTERVAL=120` : intervalle en secondes (120 = 2 minutes).
- `TTS_VOICE=fr-FR-HenriNeural` : voix masculine fran�aise. Tu peux choisir `fr-FR-DeniseNeural` pour une voix f�minine.
- `VOLUME=0.35` : volume de la musique (de 0 � 1).

Les annonces mettent la musique en pause pendant leur diffusion, puis la reprennent. Le bot doit �tre connect� au salon vocal pour les jouer.

## S�curit� et droits
- Ne partage jamais le token. S'il est expos�, r�g�n�re-le dans le Developer Portal et mets � jour `.env`.
- Utilise uniquement des musiques que tu es autoris� � diffuser.
- Le bot lit des fichiers locaux dans `musiques/` ; il ne r�cup�re pas de morceaux depuis Spotify ou YouTube.

