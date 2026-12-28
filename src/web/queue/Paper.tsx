import { Component, createRef, type ReactNode } from "react";
import { settle, type View } from "./thread";

interface Props {
  label: string;
  /** A change he made himself, after which the paper stays where it is instead of following the text. */
  turned: unknown;
  /** When he sent his last message, which he sees wherever he was reading. */
  sent?: number;
  children: ReactNode;
}

function viewOf(paper: HTMLElement): View {
  const { top } = paper.getBoundingClientRect();
  return {
    top: paper.scrollTop,
    end: paper.scrollHeight - paper.clientHeight,
    marks: [...paper.querySelectorAll<HTMLElement>("[data-pos]")].map((say) => ({ pos: Number(say.dataset.pos), top: say.getBoundingClientRect().top - top + paper.scrollTop })),
  };
}

/** A class because only `getSnapshotBeforeUpdate` can measure the text as it was before it grew. */
export class Paper extends Component<Props> {
  private paper = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(previous: Props): View | null {
    return this.paper.current && previous.turned === this.props.turned ? viewOf(this.paper.current) : null;
  }

  override componentDidUpdate(previous: Props, _state: unknown, before: View | null) {
    const paper = this.paper.current;
    if (!paper) return;
    if (this.props.sent !== undefined && previous.sent !== this.props.sent) {
      paper.scrollTop = paper.scrollHeight;
      return;
    }
    if (!before) return;
    const top = settle(before, viewOf(paper));
    if (Math.abs(top - paper.scrollTop) >= 1) paper.scrollTop = top;
  }

  override render() {
    return (
      <div className="queue-paper" ref={this.paper} tabIndex={0} role="region" aria-label={this.props.label}>
        {this.props.children}
      </div>
    );
  }
}
