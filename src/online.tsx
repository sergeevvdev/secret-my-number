import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io, type Socket } from 'socket.io-client';
import { Copy, DoorOpen, Volume2, VolumeX } from 'lucide-react';
import {
  codePattern,
  developerPlayers,
  guestAvatars,
  symbols,
  type ReactionSymbol,
  type Snapshot,
} from './contracts';
import type { Action } from './engine/game';
import { errorText, request } from './online-api';
import { GuestPortrait, LobbyTable } from './ui/LobbyTable';
import { ReactionKey, reactionLifetime } from './ui/ReactionKey';
import { Table } from './ui/Table';
import { sound } from './ui/sound';
import './style.css';
import './online.css';

const code = location.pathname.match(/^\/r\/([^/]+)\/?$/)?.[1]?.toUpperCase() || '';
const link = (v: string) => '/r/' + encodeURIComponent(v);
const devPlayer = import.meta.env.DEV
  ? developerPlayers.find((slot) => slot === new URLSearchParams(location.search).get('devPlayer'))
  : undefined;
const pageUrl = (path: string) => (devPlayer ? `${path}?devPlayer=${devPlayer}` : path);
const storage = (key: string) => (devPlayer ? `smn-dev-${devPlayer}-${key}` : `smn-${key}`);
type Ack = { ok: boolean; error?: string };
function Online() {
  const [name, setName] = useState(localStorage.getItem(storage('name')) || '');
  const [avatar, setAvatar] = useState(() => {
    const saved = Number(localStorage.getItem(storage('avatar')));
    return guestAvatars[saved] ? saved : 0;
  });
  const [avatarSelection, setAvatarSelection] = useState(0);
  const [invite, setInvite] = useState('');
  const [stage, setStage] = useState<'home' | 'join' | 'loading' | 'room'>(code ? 'loading' : 'home');
  const [room, setRoom] = useState<Snapshot | null>(null);
  const [live, setLive] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [reaction, setReaction] = useState<{
    seat: number;
    symbol: ReactionSymbol;
    receivedAt: number;
  } | null>(null);
  const [audible, setAudible] = useState(localStorage.getItem(storage('sound')) === 'on');
  const [volume, setVolume] = useState(Number(localStorage.getItem(storage('volume')) ?? 40));
  const [retry, setRetry] = useState(0);
  const socket = useRef<Socket | null>(null),
    pending = useRef(false),
    lastRevision = useRef('');
  const game = room?.game;
  const lastRoom = localStorage.getItem(storage('room'));
  const inviteUrl = (room?.inviteOrigin ?? location.origin) + link(code);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    const s = io({
      autoConnect: false,
      auth: { code, devPlayer },
      transports: ['websocket'],
      reconnectionDelayMax: 5000,
    });
    socket.current = s;
    const visibility = () => s.emit('visibility', document.hidden);
    s.on('connect', visibility);
    s.on('state', (snapshot: Snapshot) => {
      setRoom(snapshot);
      setStage('room');
      setLive(true);
      setError('');
      localStorage.setItem(storage('room'), code);
    });
    s.on('disconnect', () => setLive(false));
    s.on('connect_error', (e) => {
      setLive(false);
      setError(errorText(e));
    });
    s.on('reaction', (event: { seat: number; symbol: ReactionSymbol }) => {
      setReaction({ ...event, receivedAt: performance.now() });
    });
    s.on('left', () => {
      s.disconnect();
      location.assign(pageUrl('/'));
    });
    document.addEventListener('visibilitychange', visibility);
    request('/api/rooms/' + encodeURIComponent(code), undefined, devPlayer)
      .then((state: Snapshot) => {
        if (cancelled) return;
        setRoom(state);
        setStage('room');
        s.connect();
      })
      .catch((e) => {
        if (cancelled) return;
        setLive(false);
        if (e.status === 401) {
          setStage('join');
          setError('');
        } else {
          setStage('loading');
          setError(errorText(e));
        }
      });
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', visibility);
      s.disconnect();
      socket.current = null;
    };
  }, [retry]);
  useEffect(() => {
    if (!reaction) return;
    const t = setTimeout(() => setReaction(null), reactionLifetime);
    return () => clearTimeout(t);
  }, [reaction]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 2500);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (!game) return;
    const next = game.matchId + '/' + game.revision;
    if (audible && lastRevision.current && lastRevision.current !== next)
      sound(volume, game.phase !== 'betting');
    lastRevision.current = next;
  }, [game, audible, volume]);

  async function enter(create: boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const target = code || invite.trim().toUpperCase();
      if (!create && !codePattern.test(target)) throw new Error('Введите код из 8 символов.');
      const data = await request(
        create ? '/api/rooms' : '/api/rooms/' + target + '/join',
        { name: name.trim(), avatar },
        devPlayer,
      );
      localStorage.setItem(storage('name'), name.trim());
      localStorage.setItem(storage('avatar'), String(avatar));
      location.assign(pageUrl(link(data.code)));
    } catch (e) {
      setError(errorText(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function command(kind: string, value?: unknown) {
    const s = socket.current;
    if (!s?.connected || pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const ack: Ack = await s.timeout(5000).emitWithAck('command', { kind, value });
      if (!ack.ok) {
        setError(ack.error || 'Команда отклонена.');
        return false;
      }
      return true;
    } catch {
      setError('Ответ не пришёл. Сверяем состояние стола…');
      s.disconnect();
      s.connect();
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function play(action: Action, to?: number) {
    if (!game) return;
    void command('play', {
      action,
      to,
      revision: game.revision,
      id: Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
      matchId: game.matchId,
      handId: game.hand?.id ?? null,
    });
  }
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setNotice('Ссылка скопирована');
    } catch {
      const el = document.querySelector<HTMLInputElement>('#invite-link');
      el?.focus();
      el?.select();
      setNotice('Ссылка выделена для копирования');
    }
  }
  async function subscribe() {
    try {
      if (!room?.pushKey || !('PushManager' in window) || !navigator.serviceWorker)
        throw new Error('Push доступен в поддерживаемом браузере по HTTPS.');
      if (room.subscribed) {
        await command('subscribe', null);
        return;
      }
      if ((await Notification.requestPermission()) !== 'granted')
        throw new Error('Браузер не разрешил уведомления.');
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: room.pushKey,
        }));
      await command('subscribe', sub.toJSON());
    } catch (e) {
      setError(errorText(e));
    }
  }
  const editing = stage === 'home' || stage === 'join',
    unavailable = !live || busy;
  return (
    <div className="app isometric-room">
      <header className="topbar">
        <div className="shell top-inner">
          <h1 className="brand">
            <span>Secret</span> <span>My Number</span>
          </h1>
          {room && (
            <div className="top-actions">
              {game && <span className="local-tag">{room.code}</span>}
              <button
                className="icon-btn"
                aria-label="Звук"
                aria-pressed={audible}
                onClick={() => {
                  localStorage.setItem(storage('sound'), audible ? 'off' : 'on');
                  setAudible(!audible);
                  if (!audible) sound(volume, false);
                }}
              >
                {audible ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="shell online-shell">
        {error && (
          <p className="network-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="invite-notice" role="status">
            {notice}
          </p>
        )}
        {stage === 'loading' && (
          <section className="surface room-card">
            <h2>{error ? 'Не удалось открыть комнату' : 'Подключение к столу…'}</h2>
            <button onClick={() => setRetry((n) => n + 1)}>Повторить</button>{' '}
            <a href={pageUrl('/')}>На главную</a>
          </section>
        )}
        {editing && (
          <section className="room-card welcome">
            <div className="welcome-scene" aria-hidden="true">
              <span className="deck-card">?</span>
            </div>
            <h2>{code ? 'За стол по приглашению' : 'Сыграть с друзьями'}</h2>
            <p>
              {code
                ? 'Комната ' + code
                : 'Свою карту узнаёте при вскрытии. До этого видны только карты соперников.'}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void enter(!code && !invite.trim());
              }}
            >
              <label className="field">
                Ваше имя
                <input
                  autoComplete="nickname"
                  autoFocus
                  maxLength={36}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <div className="avatar-choices" role="group" aria-label="Аватар">
                {guestAvatars.map((label, i) => (
                  <button
                    type="button"
                    className="avatar-choice"
                    key={label}
                    aria-pressed={avatar === i}
                    aria-label={'Аватар ' + label}
                    data-preview={avatar === i && avatarSelection > 0}
                    onClick={() => {
                      setAvatar(i);
                      setAvatarSelection((selection) => selection + 1);
                    }}
                  >
                    <GuestPortrait index={i} key={avatar === i ? avatarSelection : 0} />
                  </button>
                ))}
              </div>
              {!code && (
                <label className="field">
                  Код приглашения
                  <input
                    placeholder="Для входа в комнату друга"
                    autoCapitalize="characters"
                    maxLength={8}
                    value={invite}
                    onChange={(e) => setInvite(e.target.value.toUpperCase())}
                  />
                </label>
              )}
              <button className="primary full" disabled={busy || !name.trim()}>
                {code || invite.trim() ? 'Занять место' : 'Создать комнату'}
              </button>
            </form>
            {!code && lastRoom && <a href={pageUrl(link(lastRoom))}>Вернуться за свой стол</a>}
          </section>
        )}
        {room && stage === 'room' && (
          <>
            {!live && (
              <div className="network-error" role="status">
                Восстанавливаем соединение…{' '}
                <button onClick={() => setRetry((n) => n + 1)}>Подключиться</button>
              </div>
            )}
            {game ? (
              <>
                <div inert={unavailable}>
                  <Table
                    game={game}
                    view={room.seat}
                    isometric
                    pass={null}
                    effects={{
                      sound: audible,
                      volume,
                      motion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'normal',
                      quick: false,
                      reactions: true,
                    }}
                    dispatch={play}
                    reaction={
                      reaction && (
                        <ReactionKey key={reaction.receivedAt} symbol={reaction.symbol} burst />
                      )
                    }
                    reactionSeat={reaction?.seat}
                    badges={room.players.map((m, seat) => (
                      <GuestPortrait key={seat} index={m.avatar} />
                    ))}
                    restart={
                      game.phase === 'winner' && room.seat === room.host
                        ? () => void command('rematch')
                        : undefined
                    }
                    extras={
                      <div className="online-controls reaction-keys" role="group" aria-label="Реакции">
                        {symbols.map((symbol) => (
                          <button
                            disabled={unavailable}
                            key={symbol}
                            onClick={() => void command('reaction', symbol)}
                          >
                            <ReactionKey symbol={symbol} />
                          </button>
                        ))}
                      </div>
                    }
                  />
                </div>
                {room.players.some((m) => !m.online) && (
                  <p className="offline-seats" role="status">
                    Вне сети —{' '}
                    {room.players
                      .filter((m) => !m.online)
                      .map((m) => m.name)
                      .join(', ')}
                    . Место и фишки сохранены.
                  </p>
                )}
              </>
            ) : (
              <section className="room-card lobby">
                <h2>За столом</h2>
                <div className="lobby-scene">
                  <div className="lobby-felt" aria-hidden="true">
                    <span className="deck-card">?</span>
                  </div>
                  <LobbyTable
                    room={room}
                    disabled={unavailable}
                    remove={(seat) => void command('remove-offline', seat)}
                  />
                </div>
                <div className="room-invite">
                  <span>Код комнаты</span>
                  <strong className="room-code">{room.code}</strong>
                </div>
                {room.seat === room.host ? (
                  <button
                    className="primary full"
                    disabled={
                      unavailable || room.players.length < 2 || room.players.some((m) => !m.online)
                    }
                    onClick={() => void command('start')}
                  >
                    Начать партию
                  </button>
                ) : (
                  <p>Партию начнёт хозяин комнаты.</p>
                )}
                {room.players.length < 2 && <p>Для старта нужен ещё один игрок.</p>}
                <div className="invite-line">
                  <input id="invite-link" aria-label="Пригласить друзей" readOnly value={inviteUrl} />
                  <button
                    className="invite-copy"
                    aria-label="Скопировать ссылку"
                    onClick={() => void copyInvite()}
                  >
                    <Copy size={16} aria-hidden="true" /> Пригласить
                  </button>
                </div>
              </section>
            )}
            <div className="online-options">
              {audible && (
                <label>
                  Громкость{' '}
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={volume}
                    onChange={(e) => {
                      setVolume(+e.target.value);
                      localStorage.setItem(storage('volume'), e.target.value);
                    }}
                  />
                </label>
              )}
              {import.meta.env.PROD &&
                room.pushKey &&
                window.isSecureContext &&
                'PushManager' in window && (
                  <>
                    <button disabled={unavailable} onClick={() => void subscribe()}>
                      {room.subscribed
                        ? 'Отключить уведомления комнаты'
                        : 'Включить уведомления комнаты'}
                    </button>
                    {room.subscribed && (
                      <button onClick={() => void command('test-push')}>Проверить push</button>
                    )}
                    {!game && room.seat === room.host && (
                      <button onClick={() => void command('invite')}>
                        Напомнить подписанным гостям
                      </button>
                    )}
                  </>
                )}
              <button
                className="text-button"
                disabled={unavailable}
                onClick={() => {
                  if (!game || confirm('Выйти из-за стола? Место в партии сохранится.')) {
                    if (!game) localStorage.removeItem(storage('room'));
                    void command('leave');
                  }
                }}
              >
                <DoorOpen size={16} />
                Выйти из комнаты
              </button>
            </div>
          </>
        )}
        <details className="room-rules">
          <summary>Как играть</summary>
          <p>
            За столом 2–4 человека. У каждого 50 фишек. После обязательного взноса можно сделать чек,
            поставить фишки, уравнять ставку или спасовать. При вскрытии банк получает старшая карта
            среди оставшихся. Равные карты делят банк. Цель — собрать все фишки.
          </p>
        </details>
      </main>
    </div>
  );
}
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
createRoot(document.getElementById('root')!).render(<Online />);
