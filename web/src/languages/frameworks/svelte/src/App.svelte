<script>
  let count = $state(0);
</script>

<main>
  <h1>Hello from Svelte</h1>
  <button onclick={() => count++}>Clicked {count} times</button>
</main>

<style>
  h1 {
    color: orangered;
  }
</style>
