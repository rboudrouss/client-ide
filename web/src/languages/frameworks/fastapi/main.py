from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="Hello from FastAPI")


class Task(BaseModel):
    title: str
    done: bool = False


tasks = [Task(title="Open /docs to try the other requests")]


@app.get("/")
def list_tasks() -> list[Task]:
    return tasks


@app.post("/")
def add_task(task: Task) -> Task:
    tasks.append(task)
    return task
