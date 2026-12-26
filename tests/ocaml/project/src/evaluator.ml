external multiply : int -> int -> int = "calculator_multiply"

let evaluate text =
  let lexbuf = Lexing.from_string text in
  let next = ref (Lexer.token lexbuf) in
  let advance () = next := Lexer.token lexbuf in
  let rec sum () = more_sum (product ())
  and more_sum left =
    match !next with
    | Lexer.Operator '+' -> advance (); more_sum (left + product ())
    | Lexer.Operator '-' -> advance (); more_sum (left - product ())
    | _ -> left
  and product () = more_product (atom ())
  and more_product left =
    match !next with
    | Lexer.Operator '*' -> advance (); more_product (multiply left (atom ()))
    | _ -> left
  and atom () =
    match !next with
    | Lexer.Number number -> advance (); number
    | Lexer.Operator '(' -> advance (); let value = sum () in advance (); value
    | _ -> failwith "syntax error"
  in
  sum ()
