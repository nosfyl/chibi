::  woff2: kept as octs, not a bare atom, so trailing zero bytes survive
::
|_  dat=octs
++  grow
  |%
  ++  mime  [/font/woff2 dat]
  --
++  grab
  |%
  ++  mime  |=([p=mite q=octs] q)
  ++  noun  octs
  --
++  grad  %mime
--
