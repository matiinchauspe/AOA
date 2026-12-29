import { t } from "../../i18n";
import { ForemanBox } from "./ForemanBox";
import { ForemanLine, type CardWays } from "./ForemanLine";
import type { Foreman } from "./useForeman";
import { useStream } from "./useStream";

export function ForemanTalk({ foreman, example, now, ...ways }: CardWays & { foreman: Foreman; example?: string; now: number }) {
  const { messages } = foreman;
  const stream = useStream(undefined, messages.length, messages);
  return (
    <>
      <div className="channel-stream foreman-stream" aria-label={t(ways.lang, "foreman")} {...stream}>
        {messages.map((message) => (
          <ForemanLine key={message.id} foreman={foreman} message={message} now={now} {...ways} />
        ))}
      </div>
      <ForemanBox foreman={foreman} example={example} lang={ways.lang} onSay={foreman.say} />
    </>
  );
}
