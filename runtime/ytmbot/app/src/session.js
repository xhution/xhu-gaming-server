import {
  AudioPlayerStatus, NoSubscriberBehavior, StreamType, VoiceConnectionStatus,
  createAudioPlayer, createAudioResource, entersState, joinVoiceChannel,
} from '@discordjs/voice';
import { config } from './config.js';
import { Follower } from './follower.js';
import { openStream, resolveTrack } from './youtube.js';

const MAX_QUEUE = 100;

/** Allt som hör till en server: röstkanal, följläge och YouTube-kö. */
export class Session {
  constructor(guildId, { media, log = console, createFollower = options => new Follower(options), resolve = resolveTrack, open = openStream } = {}) {
    Object.assign(this, { guildId, media, log, createFollower, resolve, open });
    this.mode = 'idle'; // idle | follow | queue
    this.volume = config.volume;
    this.connection = null;
    this.channelId = null;
    this.follower = null;
    this.items = [];
    this.current = null;
    this.source = null;
    this.playing = null; // senast lästa låtinfo från ytm-rs
    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause, maxMissedFrames: 250 } });
    this.player.on('error', error => this.log.error(`Ljudfel: ${error.message}`));
    this.player.on(AudioPlayerStatus.Idle, () => {
      if (this.mode === 'queue') this.#next();
    });
  }

  async join(channel) {
    if (this.connection && this.channelId === channel.id) return;
    this.connection?.destroy();
    const connection = joinVoiceChannel({ channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: true });
    this.connection = connection;
    this.channelId = channel.id;
    connection.on('error', error => this.log.error(`Röstfel: ${error.message}`));
    connection.on('stateChange', (_, next) => {
      if (next.status === VoiceConnectionStatus.Destroyed && this.connection === connection) {
        this.connection = null;
        this.channelId = null;
        this.stop();
      }
    });
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try { // flyttad eller kort avbrott: biblioteket kopplar upp sig igen själv
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5000),
        ]);
      } catch {
        if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
      }
    });
    connection.subscribe(this.player);
    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    } catch {
      if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
      throw new Error('Kom inte in i röstkanalen. Kontrollera att boten får Ansluta och Tala där.');
    }
  }

  async follow() {
    if (this.mode === 'follow') return this.follower.pid;
    Follower.assertReady();
    this.stop();
    const follower = this.createFollower({ volume: this.volume, log: this.log });
    this.follower = follower;
    this.mode = 'follow';
    this.player.play(createAudioResource(follower.pump, { inputType: StreamType.Raw }));
    return follower.start();
  }

  async enqueue(input, user) {
    if (this.items.length >= MAX_QUEUE) throw new Error(`Kön är full (${MAX_QUEUE} låtar).`);
    const track = { ...await this.resolve(input), user };
    if (this.mode !== 'queue') {
      this.stop();
      this.mode = 'queue';
    }
    this.items.push(track);
    if (!this.current) this.#next();
    return { track, position: this.current === track ? 0 : this.items.length };
  }

  #next() {
    this.source?.kill();
    this.source = null;
    this.current = this.items.shift() ?? null;
    if (!this.current) {
      this.mode = 'idle';
      return;
    }
    this.source = this.open(this.current.url, this.log);
    const resource = createAudioResource(this.source.stream, { inputType: StreamType.Raw, inlineVolume: true });
    resource.volume.setVolume(this.volume / 100);
    this.resource = resource;
    this.player.play(resource);
  }

  async #ytm(command) {
    const reply = await this.media.send(command);
    if (reply.ok) return;
    if (reply.error === 'no-session') throw new Error('ytm-rs är inte igång, eller har inte spelat något än.');
    this.log.error(`Mediakontroll ${command}: ${reply.error ?? 'nekades'}`);
    throw new Error('ytm-rs tog inte emot kommandot.');
  }

  #requireQueue() { if (this.mode !== 'queue') throw new Error('Inget spelas just nu. Skriv `!follow` för att starta.'); }

  async pause() {
    if (this.mode === 'follow') return this.#ytm('pause');
    this.#requireQueue();
    this.player.pause();
  }

  async resume() {
    if (this.mode === 'follow') return this.#ytm('play');
    this.#requireQueue();
    this.player.unpause();
  }

  get isPaused() {
    return this.mode === 'follow' ? Boolean(this.playing) && this.playing.status !== 'Playing' : this.player.state.status === AudioPlayerStatus.Paused;
  }

  toggle() { return this.isPaused ? this.resume() : this.pause(); }

  async skip() {
    if (this.mode === 'follow') return this.#ytm('next');
    this.#requireQueue();
    this.player.stop(true); // Idle-händelsen startar nästa
  }

  async previous() {
    if (this.mode === 'follow') return this.#ytm('previous');
    throw new Error('Föregående låt fungerar bara när boten följer ytm-rs.');
  }

  setVolume(percent) {
    if (!Number.isFinite(percent)) throw new Error('Ange en volym mellan 0 och 150.');
    this.volume = Math.round(Math.min(150, Math.max(0, percent)));
    if (this.follower) this.follower.pump.volume = this.volume;
    if (this.mode === 'queue') this.resource?.volume?.setVolume(this.volume / 100);
    return this.volume;
  }

  stop() {
    this.mode = 'idle';
    this.items.length = 0;
    this.current = null;
    this.playing = null;
    this.source?.kill();
    this.source = null;
    this.follower?.stop();
    this.follower = null;
    this.player.stop(true);
  }

  leave() {
    this.stop();
    this.connection?.destroy();
  }

  // Läser låten från ytm-rs. Ger true när något har ändrats.
  async refresh() {
    if (this.mode !== 'follow') return false;
    const reply = await this.media.send('status');
    if (this.mode !== 'follow') return false;
    const next = reply.ok ? { title: reply.title, artist: reply.artist, status: reply.status, duration: reply.duration } : null;
    const changed = JSON.stringify(next) !== JSON.stringify(this.playing);
    this.playing = next;
    return changed;
  }

  snapshot() {
    const follow = this.mode === 'follow';
    return {
      mode: this.mode,
      channelId: this.channelId,
      connected: this.connection?.state.status === VoiceConnectionStatus.Ready,
      pid: this.follower?.pid ?? null,
      paused: this.isPaused,
      volume: this.volume,
      title: follow ? this.playing?.title || null : this.current?.title ?? null,
      artist: follow ? this.playing?.artist || null : this.current?.author ?? null,
      queue: this.items.map(({ title, author, duration }) => ({ title, author, duration })),
    };
  }
}
