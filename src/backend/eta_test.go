package main

import (
	"testing"
	"time"

	bolt "go.etcd.io/bbolt"
)

func TestETAOf(t *testing.T) {
	s := int(time.Second)
	tests := []struct {
		name      string
		durations []int
		eta, slow int
	}{
		{"no builds", nil, 0, 0},
		{"too few builds", []int{60 * s, 60 * s}, 0, 0},
		{"three builds", []int{30 * s, 10 * s, 20 * s}, 20 * s, 28 * s},
		// One slow build moves neither the median nor, much, the 90th
		// percentile, unlike the mean (which would be 18 s)
		{"one slow build", []int{10 * s, 10 * s, 10 * s, 10 * s, 10 * s, 10 * s, 10 * s, 10 * s, 10 * s, 90 * s}, 10 * s, 18 * s},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			eta, slow := etaOf(tt.durations)
			if eta != tt.eta || slow != tt.slow {
				t.Errorf("etaOf(%v) = %v, %v, want %v, %v", tt.durations, time.Duration(eta), time.Duration(slow), time.Duration(tt.eta), time.Duration(tt.slow))
			}
		})
	}
}

func TestRecordBuildDurationKeepsTheLastBuilds(t *testing.T) {
	withTestDB(t)
	if err := DB.Update(func(tx *bolt.Tx) error {
		_, err := tx.Bucket(JobsBucket).CreateBucket([]byte("deploy"))
		return err
	}); err != nil {
		t.Fatal(err)
	}

	for i := 1; i <= MinETABuilds-1; i++ {
		if err := RecordBuildDuration("deploy", i*int(time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	if eta, slow := GetJobETA("deploy"); eta != 0 || slow != 0 {
		t.Errorf("with %d builds: %v, %v, want no estimate", MinETABuilds-1, time.Duration(eta), time.Duration(slow))
	}

	// 1 s to 30 s: the window keeps 11 s to 30 s
	for i := MinETABuilds; i <= 30; i++ {
		if err := RecordBuildDuration("deploy", i*int(time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	eta, slow := GetJobETA("deploy")
	if eta != 20500*int(time.Millisecond) || slow != 28100*int(time.Millisecond) {
		t.Errorf("GetJobETA = %v, %v, want 20.5s, 28.1s", time.Duration(eta), time.Duration(slow))
	}

	if eta, slow := GetJobETA("missing"); eta != 0 || slow != 0 {
		t.Errorf("missing job: %v, %v, want no estimate", time.Duration(eta), time.Duration(slow))
	}
}
