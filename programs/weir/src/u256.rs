// The uint macro emits code that uses the standard two-argument Result.
// Keeping it out of the Anchor prelude avoids the one-argument Result alias.
uint::construct_uint! {
    pub struct U256(4);
}