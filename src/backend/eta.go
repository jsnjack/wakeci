package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"slices"
	"time"

	bolt "go.etcd.io/bbolt"
)

// DurationWindowLength is how many of a job's last finished builds its
// estimate comes from. The median and 90th percentile of 20 builds keep one
// slow build from moving the estimate, as it did the mean of 5.
const DurationWindowLength = 20

// MinETABuilds is how many finished builds a job needs before it has an
// estimate
const MinETABuilds = 3

// RecordBuildDuration saves build duration in JobsBucket
func RecordBuildDuration(jobName string, duration int) error {
	err := DB.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(JobsBucket)
		jb := b.Bucket([]byte(jobName))
		if jb == nil {
			return fmt.Errorf("job with name %s is not found in JobsBucket", jobName)
		}

		// Load duration list. The key doesn't exist yet for a job that
		// hasn't completed a build, which is a normal state, not an error.
		durationListByte := jb.Get([]byte("durationList"))
		var durationList []int
		if durationListByte != nil {
			if err := json.Unmarshal(durationListByte, &durationList); err != nil {
				slog.Log(context.Background(), LevelTrace, "unmarshal duration list", "job", jobName, "err", err)
			}
		}

		durationList = append(durationList, duration)
		// Keep the last DurationWindowLength
		if len(durationList) > DurationWindowLength {
			durationList = durationList[len(durationList)-DurationWindowLength:]
		}

		// Save duration list
		newListByte, err := json.Marshal(durationList)
		if err != nil {
			return err
		}
		return jb.Put([]byte("durationList"), newListByte)
	})
	return err
}

// GetJobETA returns how long a build of the job is expected to take, in
// nanoseconds: eta is the median of its last DurationWindowLength finished
// builds, slow their 90th percentile. Both are 0 until it has MinETABuilds.
func GetJobETA(jobName string) (eta, slow int) {
	err := DB.View(func(tx *bolt.Tx) error {
		b := tx.Bucket(JobsBucket)
		jb := b.Bucket([]byte(jobName))
		if jb == nil {
			return fmt.Errorf("job with name %s is not found in JobsBucket", jobName)
		}

		// Load duration list. The key doesn't exist yet for a job that
		// hasn't completed a build, which is a normal state, not an error.
		durationListByte := jb.Get([]byte("durationList"))
		var durationList []int
		if durationListByte != nil {
			if err := json.Unmarshal(durationListByte, &durationList); err != nil {
				return err
			}
		}

		eta, slow = etaOf(durationList)
		return nil
	})

	if err != nil {
		L.Error("get job eta", "job", jobName, "err", err)
	}
	return eta, slow
}

// etaOf returns the median and the 90th percentile of durations, in
// nanoseconds; 0 and 0 with fewer than MinETABuilds
func etaOf(durations []int) (eta, slow int) {
	if len(durations) < MinETABuilds {
		return 0, 0
	}
	sorted := make([]time.Duration, len(durations))
	for i, d := range durations {
		sorted[i] = time.Duration(d)
	}
	slices.Sort(sorted)
	return int(quantile(sorted, 0.5)), int(quantile(sorted, 0.9))
}
