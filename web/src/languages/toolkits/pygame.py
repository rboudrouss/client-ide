import pygame

pygame.init()
screen = pygame.display.set_mode((640, 480))
pygame.display.set_caption("Hello from pygame")
clock = pygame.time.Clock()
position = pygame.Vector2(320, 100)
speed = pygame.Vector2(4, 0)

running = True
while running:
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False
        elif event.type == pygame.MOUSEBUTTONDOWN:
            position, speed = pygame.Vector2(event.pos), pygame.Vector2(4, 0)
    speed.y += 0.4
    position += speed
    if not 30 < position.x < 610:
        speed.x *= -1
    if position.y > 450:
        position.y, speed.y = 450, -0.9 * speed.y
    screen.fill((24, 24, 37))
    pygame.draw.circle(screen, (243, 139, 168), position, 30)
    pygame.display.flip()
    clock.tick(60)
pygame.quit()
