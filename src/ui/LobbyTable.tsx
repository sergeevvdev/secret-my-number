import type { Snapshot } from '../contracts';

export const guestAvatars = ['Лиса', 'Лягушка', 'Кот', 'Медведь'];

export function PixelAvatar({ index }: { index: number }) {
  return <span className="pixel-avatar" data-avatar={index} aria-hidden="true" />;
}

export function LobbyTable({
  room,
  disabled,
  remove,
}: {
  room: Snapshot;
  disabled: boolean;
  remove: (seat: number) => void;
}) {
  const count = room.players.length;
  return (
    <ol className="lobby-table" aria-label="Места за столом">
      {Array.from({ length: 4 }, (_, position) => {
        const seat = position < count ? (room.seat + position) % count : position;
        const member = room.players[seat];
        const status = !member?.online ? 'Вне сети' : room.host === seat ? 'Хозяин' : '';
        return (
          <li
            key={seat}
            className="lobby-seat"
            data-position={position}
            data-empty={!member}
            data-online={member?.online}
          >
            <div className="lobby-medallion" aria-hidden="true">
              {member ? <PixelAvatar index={member.avatar} /> : <span className="empty-seat">+</span>}
            </div>
            {member ? (
              <>
                <strong className="lobby-name" title={member.name}>
                  {member.name}
                </strong>
                {(position === 0 || status) && (
                  <small className="lobby-seat-status">
                    {[position === 0 && 'Вы', status].filter(Boolean).join(' · ')}
                  </small>
                )}
                {!member.online && room.host === room.seat && position !== 0 && (
                  <button
                    className="lobby-release"
                    aria-label={'Освободить место ' + member.name}
                    disabled={disabled}
                    onClick={() => remove(seat)}
                  >
                    Освободить
                  </button>
                )}
              </>
            ) : (
              <span className="lobby-name">Свободно</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
