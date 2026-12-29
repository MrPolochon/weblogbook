import asyncio
import logging
import os
import time
from pathlib import Path

import discord
from discord import app_commands
from discord.ext import commands
from dotenv import load_dotenv
import edge_tts

load_dotenv()

TOKEN = os.getenv("DISCORD_TOKEN", "").strip()
GUILD_ID = int(os.getenv("GUILD_ID", "0"))
VOICE_CHANNEL_ID = int(os.getenv("VOICE_CHANNEL_ID", "0"))
MUSIC_DIR = Path(os.getenv("MUSIC_DIR", "musiques"))
ANNOUNCEMENTS_DIR = Path(os.getenv("ANNOUNCEMENTS_DIR", "annonces"))
DEFAULT_VOLUME = float(os.getenv("VOLUME", "0.35"))
ANNOUNCEMENT_INTERVAL = int(os.getenv("ANNOUNCEMENT_INTERVAL", "120"))
TTS_VOICE = os.getenv("TTS_VOICE", "fr-FR-HenriNeural")

ANNOUNCEMENT_TEXT = (
    "Bonjour et bienvenue sur le serveur PTFS France. "
    "Un membre du staff vous déplacera vers l'un des salons vocaux situés en haut. "
    "Merci de patienter le temps qu'un membre du staff se rende disponible."
)

AUDIO_EXTENSIONS = {".mp3", ".wav", ".ogg", ".flac", ".m4a"}
AUDIO_STABLE_SECONDS = int(os.getenv("AUDIO_STABLE_SECONDS", "30"))
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("ptfr-waiting-music")

intents = discord.Intents.default()
bot = commands.Bot(command_prefix="!", intents=intents)

guild_obj = discord.Object(id=GUILD_ID) if GUILD_ID else None
player_task = None
announcement_task = None
player_enabled = True
skip_event = asyncio.Event()
voice_presence_event = asyncio.Event()
voice_empty_event = asyncio.Event()
voice_empty_event.set()
current_track = None
volume = max(0.0, min(DEFAULT_VOLUME, 1.0))


def get_playlist():
    MUSIC_DIR.mkdir(parents=True, exist_ok=True)
    now = time.time()
    tracks = []
    for path in MUSIC_DIR.iterdir():
        if not path.is_file() or path.suffix.lower() not in AUDIO_EXTENSIONS:
            continue
        try:
            # Railway peut afficher le fichier pendant le transfert SFTP.
            # Attendre qu'il soit complètement écrit avant de le lire.
            if now - path.stat().st_mtime >= AUDIO_STABLE_SECONDS:
                tracks.append(path)
        except OSError:
            continue
    return sorted(tracks)


def target_voice_channel():
    guild = bot.get_guild(GUILD_ID)
    if guild is None:
        return None
    channel = guild.get_channel(VOICE_CHANNEL_ID)
    return channel if isinstance(channel, discord.VoiceChannel) else None


def humans_in_channel(channel):
    return any(not member.bot for member in channel.members)


async def wait_while_channel_has_people(seconds):
    if voice_empty_event.is_set():
        return False
    timer = asyncio.create_task(asyncio.sleep(seconds))
    empty = asyncio.create_task(voice_empty_event.wait())
    done, pending = await asyncio.wait({timer, empty}, return_when=asyncio.FIRST_COMPLETED)
    for task in pending:
        task.cancel()
    await asyncio.gather(*pending, return_exceptions=True)
    return timer in done and not voice_empty_event.is_set()


async def prepare_announcements():
    ANNOUNCEMENTS_DIR.mkdir(parents=True, exist_ok=True)
    messages = [("bienvenue-ptfs.mp3", ANNOUNCEMENT_TEXT)]
    for filename, message in messages:
        target = ANNOUNCEMENTS_DIR / filename
        if not target.exists():
            log.info("G�n�ration de l'annonce vocale : %s", filename)
            communicate = edge_tts.Communicate(message, TTS_VOICE)
            await communicate.save(str(target))


async def ensure_voice():
    guild = bot.get_guild(GUILD_ID)
    if guild is None:
        raise RuntimeError("Serveur introuvable. Vérifie GUILD_ID.")
    channel = guild.get_channel(VOICE_CHANNEL_ID)
    if not isinstance(channel, discord.VoiceChannel):
        raise RuntimeError("Salon vocal introuvable. Vérifie VOICE_CHANNEL_ID.")

    permissions = channel.permissions_for(guild.me)
    log.info("Discord vocal permissions: connect=%s speak=%s", permissions.connect, permissions.speak)
    if not permissions.connect or not permissions.speak:
        raise RuntimeError("Le bot doit avoir les permissions Se connecter et Parler dans ce salon.")

    voice = guild.voice_client
    if voice is not None:
        if voice.is_connected():
            if voice.channel.id != VOICE_CHANNEL_ID:
                await voice.move_to(channel)
            return voice

        # Après un WebSocket vocal 4006, retirer le client périmé avant de recréer la connexion.
        log.warning("Client vocal périmé détecté; fermeture avant reconnexion.")
        try:
            await voice.disconnect(force=True)
        except Exception:
            log.exception("Échec de fermeture du client vocal périmé.")
        for _ in range(20):
            if guild.voice_client is None:
                break
            await asyncio.sleep(0.25)
        if guild.voice_client is not None:
            raise RuntimeError("Ancienne connexion vocale toujours active.")

    voice = await channel.connect(reconnect=True, timeout=30)
    state = guild.me.voice
    if state:
        log.info("Discord bot voice state: self_mute=%s server_mute=%s self_deaf=%s server_deaf=%s",
                 state.self_mute, state.mute, state.self_deaf, state.deaf)
    return voice


async def play_announcement(voice, path):
    if not path.exists() or not voice.is_connected():
        return

    was_playing = voice.is_playing()
    was_paused = voice.is_paused()
    if was_playing:
        voice.pause()

    finished = asyncio.Event()

    def after_playback(error):
        if error:
            log.error("Erreur annonce vocale : %s", error)
        bot.loop.call_soon_threadsafe(finished.set)

    try:
        voice.play(discord.FFmpegPCMAudio(str(path), before_options="-nostdin", options="-vn"),
                   after=after_playback)
        await finished.wait()
    finally:
        if voice.is_playing():
            voice.stop()
        if was_playing and voice.is_connected() and voice.is_paused():
            voice.resume()
        elif was_paused and voice.is_connected():
            voice.pause()


async def announcement_loop():
    await bot.wait_until_ready()
    while not bot.is_closed():
        if not player_enabled:
            await asyncio.sleep(1)
            continue

        await voice_presence_event.wait()
        channel = target_voice_channel()
        if channel is None or not humans_in_channel(channel):
            await asyncio.sleep(0.25)
            continue

        # Première annonce 30 secondes après l'arrivée d'une personne.
        if not await wait_while_channel_has_people(30):
            continue

        while not bot.is_closed() and player_enabled:
            channel = target_voice_channel()
            if channel is None or not humans_in_channel(channel):
                break

            guild = bot.get_guild(GUILD_ID)
            voice = guild.voice_client if guild else None
            if voice and voice.is_connected():
                loop = asyncio.get_running_loop()
                started_at = loop.time()
                await play_announcement(voice, ANNOUNCEMENTS_DIR / "bienvenue-ptfs.mp3")
                # Cadence d'une minute entre les débuts des annonces.
                delay = max(0, 60 - (loop.time() - started_at))
            else:
                delay = 1

            if not await wait_while_channel_has_people(delay):
                break


async def player_loop():
    global current_track
    await bot.wait_until_ready()
    while not bot.is_closed():
        if not player_enabled:
            await asyncio.sleep(2)
            continue

        channel = target_voice_channel()
        if channel is None:
            log.error("Salon vocal %s introuvable. Vérifie VOICE_CHANNEL_ID.", VOICE_CHANNEL_ID)
            await asyncio.sleep(30)
            continue

        # Ne pas rejoindre seul; tolérer le léger retard du cache Discord.
        if not humans_in_channel(channel):
            if voice_presence_event.is_set():
                await asyncio.sleep(0.25)
            else:
                await voice_presence_event.wait()
            continue

        playlist = get_playlist()
        if not playlist:
            log.warning("Aucun fichier audio dans le dossier %s", MUSIC_DIR)
            await asyncio.sleep(15)
            continue

        try:
            voice = await ensure_voice()
            if not humans_in_channel(channel):
                if voice.is_connected():
                    await voice.disconnect(force=True)
                continue
            for track in playlist:
                if not player_enabled or bot.is_closed():
                    break
                if not voice.is_connected():
                    break

                current_track = track.name
                skip_event.clear()
                log.info("Lecture : %s", track.name)

                source = discord.PCMVolumeTransformer(
                    discord.FFmpegPCMAudio(str(track), before_options="-nostdin", options="-vn"),
                    volume=volume
                )
                finished = asyncio.Event()

                def after_playback(error):
                    if error:
                        log.error("Erreur audio : %s", error)
                    bot.loop.call_soon_threadsafe(finished.set)

                voice.play(source, after=after_playback)
                finish_task = asyncio.create_task(finished.wait())
                skip_task = asyncio.create_task(skip_event.wait())
                done, pending = await asyncio.wait(
                    {finish_task, skip_task},
                    return_when=asyncio.FIRST_COMPLETED
                )
                for task in pending:
                    task.cancel()
                if voice.is_playing():
                    voice.stop()

            current_track = None
            await asyncio.sleep(1)

        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Probl�me du lecteur. Nouvelle tentative dans 10 secondes.")
            current_track = None
            await asyncio.sleep(10)


@bot.event
async def on_ready():
    global player_task, announcement_task
    log.info("Connect� en tant que %s (%s)", bot.user, bot.user.id)
    try:
        if GUILD_ID:
            bot.tree.copy_global_to(guild=guild_obj)
            await bot.tree.sync(guild=guild_obj)
        else:
            await bot.tree.sync()
        log.info("Commandes slash synchronis�es.")
    except Exception:
        log.exception("�chec de synchronisation des commandes.")

    try:
        await prepare_announcements()
    except Exception:
        log.exception("�chec de cr�ation des annonces vocales. V�rifie la connexion Internet et edge-tts.")

    if player_task is None or player_task.done():
        player_task = asyncio.create_task(player_loop())
    if announcement_task is None or announcement_task.done():
        announcement_task = asyncio.create_task(announcement_loop())

    # Si des personnes attendent déjà lors du démarrage, elles peuvent
    # déclencher la diffusion ; le bot reste déconnecté si le salon est vide.
    channel = target_voice_channel()
    if channel and humans_in_channel(channel):
        voice_empty_event.clear()
        voice_presence_event.set()


@bot.event
async def on_voice_state_update(member, before, after):
    if member.bot:
        return

    entered_target = (
        after.channel is not None
        and after.channel.id == VOICE_CHANNEL_ID
        and (before.channel is None or before.channel.id != VOICE_CHANNEL_ID)
    )
    left_target = (
        before.channel is not None
        and before.channel.id == VOICE_CHANNEL_ID
        and (after.channel is None or after.channel.id != VOICE_CHANNEL_ID)
    )

    if entered_target:
        log.info("%s est entré dans le salon d'attente.", member)
        voice_empty_event.clear()
        voice_presence_event.set()
        return

    if left_target:
        # Laisser Discord mettre à jour channel.members avant le test du dernier départ.
        await asyncio.sleep(0.25)
        if not humans_in_channel(before.channel):
            voice_presence_event.clear()
            voice_empty_event.set()
            voice = before.channel.guild.voice_client
            if voice and voice.is_connected():
                if voice.is_playing() or voice.is_paused():
                    voice.stop()
                await voice.disconnect(force=True)
                log.info("Salon d'attente vide : déconnexion du bot.")


@bot.tree.command(name="start", description="D�marrer la musique et les annonces PTFR")
@app_commands.guild_only()
async def start(interaction: discord.Interaction):
    global player_enabled, player_task, announcement_task
    if not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("Commande r�serv�e aux administrateurs.", ephemeral=True)
        return
    player_enabled = True
    channel = target_voice_channel()
    if channel and humans_in_channel(channel):
        voice_empty_event.clear()
        voice_presence_event.set()
    if player_task is None or player_task.done():
        player_task = asyncio.create_task(player_loop())
    if announcement_task is None or announcement_task.done():
        announcement_task = asyncio.create_task(announcement_loop())
    await interaction.response.send_message("La musique et les annonces PTFR sont activ�es.", ephemeral=True)


@bot.tree.command(name="pause", description="Mettre la musique en pause")
@app_commands.guild_only()
async def pause(interaction: discord.Interaction):
    if not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("Commande r�serv�e aux administrateurs.", ephemeral=True)
        return
    voice = interaction.guild.voice_client
    if voice and voice.is_playing():
        voice.pause()
        await interaction.response.send_message("Musique mise en pause.", ephemeral=True)
    else:
        await interaction.response.send_message("Aucune musique n'est en cours.", ephemeral=True)


@bot.tree.command(name="resume", description="Reprendre la musique")
@app_commands.guild_only()
async def resume(interaction: discord.Interaction):
    if not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("Commande r�serv�e aux administrateurs.", ephemeral=True)
        return
    voice = interaction.guild.voice_client
    if voice and voice.is_paused():
        voice.resume()
        await interaction.response.send_message("Musique reprise.", ephemeral=True)
    else:
        await interaction.response.send_message("La musique n'est pas en pause.", ephemeral=True)


@bot.tree.command(name="skip", description="Passer � la musique suivante")
@app_commands.guild_only()
async def skip(interaction: discord.Interaction):
    if not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("Commande r�serv�e aux administrateurs.", ephemeral=True)
        return
    voice = interaction.guild.voice_client
    if voice and (voice.is_playing() or voice.is_paused()):
        skip_event.set()
        await interaction.response.send_message("Musique suivante.", ephemeral=True)
    else:
        await interaction.response.send_message("Aucune musique � passer.", ephemeral=True)


@bot.tree.command(name="stop", description="Arr�ter et d�connecter le bot")
@app_commands.guild_only()
async def stop(interaction: discord.Interaction):
    global player_enabled
    if not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("Commande r�serv�e aux administrateurs.", ephemeral=True)
        return
    player_enabled = False
    voice_presence_event.clear()
    voice_empty_event.set()
    voice = interaction.guild.voice_client
    if voice:
        if voice.is_playing() or voice.is_paused():
            voice.stop()
        await voice.disconnect(force=True)
    await interaction.response.send_message("Diffusion et annonces arr�t�es. Utilise /start pour relancer.", ephemeral=True)


@bot.tree.command(name="testaudio", description="Tester le son du bot avec une tonalité de 3 secondes")
@app_commands.guild_only()
async def testaudio(interaction: discord.Interaction):
    if not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("Commande réservée aux administrateurs.", ephemeral=True)
        return

    voice = interaction.guild.voice_client
    if not voice or not voice.is_connected():
        await interaction.response.send_message("Le bot n'est pas connecté au vocal.", ephemeral=True)
        return

    was_playing = voice.is_playing()
    was_paused = voice.is_paused()
    if was_playing:
        voice.pause()

    finished = asyncio.Event()

    def after_tone(error):
        if error:
            log.error("Erreur du test audio : %s", error)
        bot.loop.call_soon_threadsafe(finished.set)

    try:
        source = discord.PCMVolumeTransformer(
            discord.FFmpegPCMAudio(
                "sine=frequency=880:duration=3",
                before_options="-f lavfi",
                options="-vn"
            ),
            volume=1.0
        )
        voice.play(source, after=after_tone)
        await interaction.response.send_message(
            "Test lancé : tonalité de 3 secondes. Dis-moi si tu l'entends.",
            ephemeral=True
        )
        await finished.wait()
    except Exception:
        log.exception("Impossible de jouer le test audio.")
        if not interaction.response.is_done():
            await interaction.response.send_message("Le test audio a échoué; regarde les logs Railway.", ephemeral=True)
    finally:
        if voice.is_playing():
            voice.stop()
        if was_playing and voice.is_connected() and voice.is_paused():
            voice.resume()
        elif was_paused and voice.is_connected():
            voice.pause()


@bot.tree.command(name="nowplaying", description="Afficher la musique en cours")
@app_commands.guild_only()
async def nowplaying(interaction: discord.Interaction):
    if current_track:
        await interaction.response.send_message(f"?? En cours : **{current_track}**", ephemeral=True)
    else:
        await interaction.response.send_message("Aucune musique en cours pour le moment.", ephemeral=True)


@bot.tree.command(name="volume", description="R�gler le volume (0 � 100)")
@app_commands.describe(level="Volume souhait�, entre 0 et 100")
@app_commands.guild_only()
async def set_volume(interaction: discord.Interaction, level: app_commands.Range[int, 0, 100]):
    global volume
    if not interaction.user.guild_permissions.administrator:
        await interaction.response.send_message("Commande r�serv�e aux administrateurs.", ephemeral=True)
        return
    volume = level / 100
    voice = interaction.guild.voice_client
    if voice and isinstance(voice.source, discord.PCMVolumeTransformer):
        voice.source.volume = volume
    await interaction.response.send_message(f"Volume r�gl� � {level} %.", ephemeral=True)


if not TOKEN:
    raise RuntimeError("DISCORD_TOKEN manquant dans le fichier .env")
if not GUILD_ID or not VOICE_CHANNEL_ID:
    raise RuntimeError("Renseigne GUILD_ID et VOICE_CHANNEL_ID dans le fichier .env")

bot.run(TOKEN)

