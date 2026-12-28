local x, y = 400, 300

function love.load()
  love.window.setTitle("Hello from LÖVE")
end

function love.update(dt)
  if love.keyboard.isDown("left") then x = x - 200 * dt end
  if love.keyboard.isDown("right") then x = x + 200 * dt end
  if love.keyboard.isDown("up") then y = y - 200 * dt end
  if love.keyboard.isDown("down") then y = y + 200 * dt end
end

function love.draw()
  love.graphics.print("Move the circle with the arrow keys", 20, 20)
  love.graphics.setColor(0.98, 0.7, 0.53)
  love.graphics.circle("fill", x, y, 40)
  love.graphics.setColor(1, 1, 1)
end
