Add an optional --through N after the journal filename in the bin count command.
Count only the first N movements, including transfers. Do not validate movements
after that point. Zero means no movements. Values past the end count everything.
N must be a nonnegative safe integer written in decimal digits. Accept leading
zeros. A missing value, a duplicate flag and all other invalid options must give
the existing Invalid options error before reading the file. Keep the default
unchanged and test the boundary.
