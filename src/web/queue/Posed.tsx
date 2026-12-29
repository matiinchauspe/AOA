import type { Question } from "../../model/question";
import { AgentText, inline } from "./AgentText";

export function Posed({ question: { parts, answerable } }: { question: Question & { answerable: boolean } }) {
  return (
    <section className="posed">
      {parts.map(({ question, options }, i) => (
        <div key={i}>
          <AgentText text={question} />
          {!answerable && (
            <ol>
              {options.map(({ label, description }, j) => (
                <li key={j}>
                  <b>{inline(label)}</b>
                  {description !== undefined && <span>{inline(description)}</span>}
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
    </section>
  );
}
