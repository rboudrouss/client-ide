import { openIde } from './browser.mjs';

const { page, test, inGuest, until, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

const COUNTER = `
import tkinter as tk
root = tk.Tk()
root.title("Counter")
root.resizable(False, False)
count = tk.IntVar()
entry = tk.Entry(root)
entry.pack()
tk.Button(root, text="Add", width=20, height=5, command=lambda: count.set(count.get() + 1)).pack()
count.trace_add("write", lambda *_: open("/tmp/count", "w").write(str(count.get())))
entry.bind("<Return>", lambda _: open("/tmp/text", "w").write(entry.get()))
root.mainloop()
`;
const TRIANGLE = `
#include <raylib.h>
int main(void) {
  InitWindow(800, 450, "Triangle");
  for (int frame = 0; !WindowShouldClose(); frame++) {
    BeginDrawing();
    ClearBackground(BLUE);
    DrawTriangle((Vector2){400, 50}, (Vector2){200, 400}, (Vector2){600, 400}, RED);
    EndDrawing();
    if (frame == 30) SaveFileText("/tmp/drawn", (char *)TextFormat("%d", GetScreenWidth()));
  }
  CloseWindow();
}
`;

const start = (command) => page.evaluate(async (command) => {
  const { output } = await window.vm.spawn('bash', ['-lc', command], { cwd: '/home/user/project' });
  window.output = '';
  output.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({ write: (text) => { window.output += text; } }));
}, command);
const tab = (name) => page.getByRole('tab', { name });
const canvas = page.locator('.screen canvas');
const install = async (...packages) => {
  const { exitCode, stderr } = await inGuest(`apk add ${packages.join(' ')}`);
  if (exitCode) throw new Error(stderr);
};

await test('the guest starts', guestReady);
await test('a program opens its window in a tab', async () => {
  await install('python3-tkinter');
  await inGuest('cat > counter.py', COUNTER);
  await start('python counter.py');
  await tab('Counter').waitFor({ timeout: 40_000 });
  await canvas.first().waitFor();
});
await test('it takes clicks and keys', async () => {
  await page.waitForTimeout(1000);
  const { x, y, width, height } = await canvas.first().boundingBox();
  await page.mouse.click(x + width / 2, y + height * 0.7);
  await untilFile('/tmp/count', '1');
  await page.mouse.click(x + width / 2, y + 10);
  await page.keyboard.press('Shift+KeyH');
  await page.keyboard.type('ello');
  await page.keyboard.press('Enter');
  await untilFile('/tmp/text', 'Hello');
});
await test('closing the tab closes the program', async () => {
  await tab('Counter').hover();
  await tab('Counter').getByRole('button', { name: /^Close/ }).click();
  await until(async () => (await page.evaluate(() => window.vm.exec('pgrep', ['-f', 'counter.py']))).exitCode === 1);
});
await test('a program draws with OpenGL', async () => {
  await install('raylib-dev');
  await inGuest('cat > triangle.c', TRIANGLE);
  await start('cc triangle.c -o triangle -lraylib -lm && ./triangle');
  await tab('Triangle').waitFor({ timeout: 60_000 });
  await untilFile('/tmp/drawn', '800');
  const [red, , blue] = await canvas.first().evaluate((drawn) => {
    const copy = new OffscreenCanvas(drawn.width, drawn.height);
    const context = copy.getContext('2d');
    context.drawImage(drawn, 0, 0);
    return context.getImageData(drawn.width / 2, drawn.height / 2, 1, 1).data;
  });
  if (red < 200 || blue > 100) throw new Error(`the center has ${red} of red and ${blue} of blue`);
});
await test('a program that ends closes its tab', async () => {
  await inGuest('pkill triangle');
  await tab('Triangle').waitFor({ state: 'detached', timeout: 20_000 });
});
if (process.exitCode) console.log(await page.evaluate(() => window.output));
await finish();
