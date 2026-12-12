use std::collections::VecDeque;
use std::sync::Arc;

pub use bytes::{Buf, BufMut, Bytes, BytesMut};
pub use indexmap::{IndexMap, IndexSet};
pub use parking_lot::{Mutex, RwLock};
pub use rustc_hash::{FxBuildHasher, FxHashMap, FxHashSet};
pub use smallvec::{smallvec, SmallVec};

/// Fixed-capacity O(1) ring buffer for live transcripts, SSE event replay, and telemetry windows.
#[derive(Debug, Clone)]
pub struct BoundedRingBuffer<T> {
    buf: VecDeque<T>,
    capacity: usize,
    total_pushed: u64,
}

impl<T> BoundedRingBuffer<T> {
    pub fn with_capacity(capacity: usize) -> Self {
        let cap = capacity.max(1);
        Self {
            buf: VecDeque::with_capacity(cap),
            capacity: cap,
            total_pushed: 0,
        }
    }

    pub fn push(&mut self, value: T) -> Option<T> {
        self.total_pushed = self.total_pushed.saturating_add(1);
        let evicted = if self.buf.len() == self.capacity {
            self.buf.pop_front()
        } else {
            None
        };
        self.buf.push_back(value);
        evicted
    }

    pub fn len(&self) -> usize {
        self.buf.len()
    }

    pub fn is_empty(&self) -> bool {
        self.buf.is_empty()
    }

    pub fn capacity(&self) -> usize {
        self.capacity
    }

    pub fn total_pushed(&self) -> u64 {
        self.total_pushed
    }

    pub fn iter(&self) -> impl Iterator<Item = &T> {
        self.buf.iter()
    }

    pub fn tail(&self, count: usize) -> impl Iterator<Item = &T> {
        let skip = self.buf.len().saturating_sub(count);
        self.buf.iter().skip(skip)
    }

    pub fn clear(&mut self) {
        self.buf.clear();
    }
}

/// Thread-safe `Arc<str>` interner backed by `FxHashSet` + `parking_lot::RwLock`.
#[derive(Debug, Default)]
pub struct StringInterner {
    pool: RwLock<FxHashSet<Arc<str>>>,
}

impl StringInterner {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn intern(&self, value: &str) -> Arc<str> {
        {
            let guard = self.pool.read();
            if let Some(existing) = guard.get(value) {
                return Arc::clone(existing);
            }
        }
        let mut guard = self.pool.write();
        if let Some(existing) = guard.get(value) {
            return Arc::clone(existing);
        }
        let arc: Arc<str> = Arc::from(value);
        guard.insert(Arc::clone(&arc));
        arc
    }

    pub fn len(&self) -> usize {
        self.pool.read().len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_buffer_evicts_oldest_at_capacity() {
        let mut ring = BoundedRingBuffer::with_capacity(3);
        assert_eq!(ring.push(1), None);
        assert_eq!(ring.push(2), None);
        assert_eq!(ring.push(3), None);
        assert_eq!(ring.push(4), Some(1));
        assert_eq!(ring.push(5), Some(2));
        let items: Vec<i32> = ring.iter().copied().collect();
        assert_eq!(items, vec![3, 4, 5]);
        assert_eq!(ring.total_pushed(), 5);
        let tail: Vec<i32> = ring.tail(2).copied().collect();
        assert_eq!(tail, vec![4, 5]);
    }

    #[test]
    fn string_interner_reuses_arc_pointer() {
        let interner = StringInterner::new();
        let a = interner.intern("claude-sonnet-4");
        let b = interner.intern("claude-sonnet-4");
        assert!(Arc::ptr_eq(&a, &b));
        assert_eq!(interner.len(), 1);
    }
}
