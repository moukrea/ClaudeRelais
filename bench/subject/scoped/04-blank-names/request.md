Somebody added a member whose name is three spaces, and now there is a blank line in the member list.

A name that is empty or only spaces must be refused with 400 `invalid_input`, for members and for tools alike, through the API and the command line. And names are kept without the spaces around them: `"  Ada  "` is saved as `Ada`. Spaces inside a name stay as they are.
