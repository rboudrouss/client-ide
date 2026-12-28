#include <raylib.h>

int main(void) {
    InitWindow(800, 450, "Hello from raylib");
    SetTargetFPS(60);
    Camera3D camera = {
        .position = {4, 3, 4}, .up = {0, 1, 0}, .fovy = 45, .projection = CAMERA_PERSPECTIVE,
    };
    Vector3 cube = {0, 0.5f, 0};
    while (!WindowShouldClose()) {
        UpdateCamera(&camera, CAMERA_ORBITAL);
        if (IsKeyDown(KEY_LEFT)) cube.x -= 0.05f;
        if (IsKeyDown(KEY_RIGHT)) cube.x += 0.05f;
        BeginDrawing();
        ClearBackground(RAYWHITE);
        BeginMode3D(camera);
        DrawCube(cube, 1, 1, 1, ORANGE);
        DrawCubeWires(cube, 1, 1, 1, MAROON);
        DrawGrid(10, 1);
        EndMode3D();
        DrawText("Move the cube with the arrow keys", 20, 20, 20, DARKGRAY);
        DrawFPS(700, 20);
        EndDrawing();
    }
    CloseWindow();
}
