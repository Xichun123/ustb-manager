package domain

import (
	"errors"
	"fmt"
)

var (
	ErrSessionExpired = errors.New("登录已失效，请重新登录")
	ErrRateLimited    = errors.New("教务系统请求过于频繁，请稍后重试")
	ErrUnavailable    = errors.New("无法连接学校系统，请检查网络后重试")
	ErrInvalidInput   = errors.New("请求参数无效")
	ErrCourseConflict = errors.New("存在选课时间冲突")
	ErrCourseBlocked  = errors.New("当前不满足选课条件，已禁止操作")
)

// UpstreamError represents a structured error returned by school upstream services.
type UpstreamError struct {
	StatusCode int
	Code       string
	Message    string
	Err        error
}

func (e *UpstreamError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	if e.Err != nil {
		return e.Err.Error()
	}
	return fmt.Sprintf("school upstream error (%d)", e.StatusCode)
}

func (e *UpstreamError) Unwrap() error {
	return e.Err
}

// IsSessionExpired returns true if err indicates an expired school session.
func IsSessionExpired(err error) bool {
	return errors.Is(err, ErrSessionExpired)
}

// IsRateLimited returns true if err indicates upstream throttling.
func IsRateLimited(err error) bool {
	return errors.Is(err, ErrRateLimited)
}

// IsUnavailable returns true if err indicates transient network or 5xx unavailability.
func IsUnavailable(err error) bool {
	return errors.Is(err, ErrUnavailable)
}
