from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal, Optional, Union
from uuid import UUID

import jiter
import jsonschema
import rpds
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, HttpUrl, TypeAdapter, ValidationError, computed_field


class Item(BaseModel):
    model_config = ConfigDict(frozen=True, extra='forbid')
    name: str = Field(min_length=2, pattern=r'^\w+$')
    price: Decimal
    when: datetime
    id: UUID
    page: HttpUrl
    kind: Literal['a', 'b'] = 'a'
    tags: Annotated[list[str], AfterValidator(sorted)] = []


class Order(BaseModel):
    items: dict[int, Item]
    day: Optional[date] = None
    big: int = 2**80
    either: Union[int, str, None] = None

    @computed_field
    @property
    def total(self) -> Decimal:
        return sum(item.price for item in self.items.values())


ITEM = {'name': 'été', 'price': '3.10', 'when': '2026-01-02T03:04:05+02:00', 'id': '12345678123456781234567812345678', 'page': 'https://exämple.org/a b', 'tags': ['z', 'b']}
order = Order.model_validate({'items': {'1': ITEM, 2: ITEM}, 'day': '2026-02-03', 'either': 'x'})
print(order)
print(order.model_dump_json(indent=1))
print(Order.model_validate_json(order.model_dump_json(exclude={'total'})) == order)
print(Order.model_json_schema(mode='serialization'))
for wrong in [{'items': {'q': {**ITEM, 'name': 'a!', 'price': 'x', 'more': 1}}}, {'items': 3, 'big': 1.5, 'day': '2026-02-30'}]:
    try:
        Order.model_validate(wrong)
    except ValidationError as error:
        print(error)
print(TypeAdapter(list[int]).validate_json(b'[1, "2", 3.0]'))

print(jiter.from_json(b'{"a": [1, 2.5, null, 123456789012345678901234567890], "b": "\\u00e9"}'))
print(jiter.from_json(b'{"a": [1, "tru', partial_mode='trailing-strings'))
table = rpds.HashTrieMap({'a': 1})
print(table.insert('b', 2).get('b'), table.get('b'), rpds.List([1, 2]).push_front(0))
for error in jsonschema.Draft202012Validator({'properties': {'a': {'type': 'integer'}, 'b': {'$ref': '#/$defs/b'}}, '$defs': {'b': {'maximum': 3}}}).iter_errors({'a': 'x', 'b': 4}):
    print(error.message, list(error.path))
