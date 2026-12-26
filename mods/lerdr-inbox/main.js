// lerdr's inbox (cmd-j, the sidebar's Inbox): Go to, opened on what wants the
// person. Agents that wait, agents that finished unseen, then the notes kept from
// earlier. dev/sync.sh copies lerdr-goto's main.js here as goto.js.

import Goto from "./goto.js";

export default class Inbox extends Goto {
  init(p, cx) {
    this.inbox = true;
    super.init(p, cx);
  }
}
