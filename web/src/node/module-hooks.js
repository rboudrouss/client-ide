const without = (hooks, removed) => hooks.filter((hook) => hook !== removed);

function run(hooks, value, context, last) {
  const [hook, ...others] = hooks;
  if (!hook) return last(value, context);
  return hook(value, context, (nextValue = value, changes = {}) => run(others, nextValue, { ...context, ...changes }, last));
}

export class ModuleHooks {
  #resolving = [];
  #loading = [];

  get canResolve() {
    return this.#resolving.length > 0;
  }

  register({ resolve, load }) {
    if (resolve) this.#resolving = [resolve, ...this.#resolving];
    if (load) this.#loading = [load, ...this.#loading];
    return {
      deregister: () => {
        this.#resolving = without(this.#resolving, resolve);
        this.#loading = without(this.#loading, load);
      },
    };
  }

  resolve = (specifier, context, last) => run(this.#resolving, specifier, context, last);

  load = (url, context, last) => run(this.#loading, url, context, last);
}
