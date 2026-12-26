{
type token = Number of int | Operator of char | End
}

rule token = parse
  | [' ' '\t' '\n'] { token lexbuf }
  | ['0'-'9']+ as digits { Number (int_of_string digits) }
  | ['+' '-' '*' '(' ')'] as operator { Operator operator }
  | eof { End }
