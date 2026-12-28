#include <SDL3/SDL.h>

int main(void) {
    SDL_Window *window;
    SDL_Renderer *renderer;
    if (!SDL_Init(SDL_INIT_VIDEO) || !SDL_CreateWindowAndRenderer("Hello from SDL", 640, 480, SDL_WINDOW_RESIZABLE, &window, &renderer)) {
        SDL_Log("%s", SDL_GetError());
        return 1;
    }
    SDL_SetRenderVSync(renderer, 1);
    SDL_FRect square = {0, 0, 80, 80};
    float dx = 4, dy = 3;
    for (;;) {
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            if (event.type == SDL_EVENT_QUIT) return 0;
            if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN) {
                square.x = event.button.x - square.w / 2;
                square.y = event.button.y - square.h / 2;
            }
        }
        int width, height;
        SDL_GetWindowSize(window, &width, &height);
        if (square.x + dx < 0 || square.x + square.w + dx > width) dx = -dx;
        if (square.y + dy < 0 || square.y + square.h + dy > height) dy = -dy;
        square.x += dx;
        square.y += dy;
        SDL_SetRenderDrawColor(renderer, 24, 24, 37, 255);
        SDL_RenderClear(renderer);
        SDL_SetRenderDrawColor(renderer, 137, 180, 250, 255);
        SDL_RenderFillRect(renderer, &square);
        SDL_RenderPresent(renderer);
    }
}
