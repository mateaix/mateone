use std::hint::black_box;
use std::time::Instant;

use mateone_agent_runtime::file_browser::fuzzy_score_path;
use mateone_agent_runtime::rope::{compute_diff_hunks, RopeBuffer};
use mateone_collections::BoundedRingBuffer;

fn main() {
    // 1. RopeBuffer + DiffHunks across 2,500 lines
    let before: String = (0..2500)
        .map(|i| format!("let value_{i} = compute_score({i});\n"))
        .collect();
    let after = before.replace("compute_score(1200)", "compute_score_fast(1200)");

    let t0 = Instant::now();
    let rope = RopeBuffer::from_str_text(black_box(&before));
    let rope_after = RopeBuffer::from_str_text(black_box(&after));
    let hunks = compute_diff_hunks(black_box(&rope), black_box(&rope_after), 3);
    let dt_rope = t0.elapsed();
    assert!(rope.line_count() >= 2500);
    assert_eq!(hunks.len(), 1);
    println!(
        "[bench] rope_from_str+diff_2500_lines: {:?} (chunks={}, hunks={})",
        dt_rope,
        rope.chunk_count(),
        hunks.len()
    );

    // 2. BoundedRingBuffer 100,000 pushes
    let t1 = Instant::now();
    let mut ring: BoundedRingBuffer<u64> = BoundedRingBuffer::with_capacity(512);
    for i in 0..100_000u64 {
        ring.push(black_box(i));
    }
    let dt_ring = t1.elapsed();
    assert_eq!(ring.len(), 512);
    assert_eq!(ring.total_pushed(), 100_000);
    println!("[bench] bounded_ring_100k_pushes: {:?}", dt_ring);

    // 3. Fuzzy file path scoring across 5,000 paths
    let paths: Vec<String> = (0..5000)
        .map(|i| format!("apps/web/src/features/module_{i}/WorkflowDagView_{i}.tsx"))
        .collect();
    let t2 = Instant::now();
    let mut matched = 0usize;
    for path in &paths {
        if fuzzy_score_path(black_box("wfdag"), black_box(path)).is_some() {
            matched += 1;
        }
    }
    let dt_fuzzy = t2.elapsed();
    assert!(matched > 0);
    println!(
        "[bench] fuzzy_score_5000_paths: {:?} (matched={})",
        dt_fuzzy, matched
    );
}
