import { EventEmitter } from "node:events";
import type { EventRecord, TaskState } from "./types.ts";

export type BusMessage =
  | { kind: "event"; taskId: string; event: EventRecord }
  | { kind: "state"; taskId: string; state: TaskState };

class HandyEventBus extends EventEmitter {
  publishEvent(event: EventRecord): void {
    const msg: BusMessage = { kind: "event", taskId: event.taskId, event };
    this.emit(`task:${event.taskId}`, msg);
    this.emit("all", msg);
  }

  publishState(state: TaskState): void {
    const msg: BusMessage = { kind: "state", taskId: state.taskId, state };
    this.emit(`task:${state.taskId}`, msg);
    this.emit("all", msg);
  }

  subscribeTask(taskId: string, fn: (msg: BusMessage) => void): () => void {
    const key = `task:${taskId}`;
    this.on(key, fn);
    return () => this.off(key, fn);
  }
}

export const eventBus = new HandyEventBus();
eventBus.setMaxListeners(100);
