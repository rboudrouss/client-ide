const nativeTimeout = setTimeout.bind(globalThis);

export class Activity {
  #count = 0;
  #whenIdle;

  start(whenIdle) {
    this.#whenIdle = whenIdle;
    this.#check();
  }

  hold() {
    let isHeld = true;
    this.#count++;
    return () => {
      if (!isHeld) return;
      isHeld = false;
      this.#count--;
      this.#check();
    };
  }

  track(promise) {
    const release = this.hold();
    promise.then(release, release);
    return promise;
  }

  tracking = (run) => (...args) => this.track(run(...args));

  #check() {
    if (this.#count || !this.#whenIdle) return;
    nativeTimeout(() => nativeTimeout(() => this.#count || this.#whenIdle?.()));
  }
}

export function trackedStream(activity, stream) {
  const reader = stream.getReader();
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await activity.track(reader.read());
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  }, { highWaterMark: 0 });
}
