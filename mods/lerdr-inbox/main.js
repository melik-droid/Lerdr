// lerdr's inbox (cmd-j, the sidebar's Inbox): Go to, opened on what wants the
// person. By workspace and space: agents that wait, agents that finished unseen,
// then the notes kept from earlier; Tab narrows it to one of them. dev/sync.sh copies lerdr-goto's main.js here as goto.js.

import Goto from "./goto.js";

export default class Inbox extends Goto {
  init(p, cx) {
    this.inbox = true;
    super.init(p, cx);
  }
}
