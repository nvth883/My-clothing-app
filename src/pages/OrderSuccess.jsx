import React, { useEffect, useMemo, useState } from 'react';
import { Button, Card, Col, Divider, Empty, Result, Row, Spin, Statistic, Typography } from 'antd';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import ProductCard from '../components/ProductCard';

const { Title, Text } = Typography;
const ORDER_SUCCESS_STORAGE_KEY = 'orderSuccessData';

function OrderSuccess() {
    const location = useLocation();
    const navigate = useNavigate();
    const [orderInfo, setOrderInfo] = useState(() => {
        if (location.state) {
            return location.state;
        }

        try {
            const stored = sessionStorage.getItem(ORDER_SUCCESS_STORAGE_KEY);
            return stored ? JSON.parse(stored) : null;
        } catch (error) {
            console.error('Error reading order success data:', error);
            return null;
        }
    });
    const [recommendations, setRecommendations] = useState([]);
    const [loadingRecommendations, setLoadingRecommendations] = useState(true);

    useEffect(() => {
        if (location.state) {
            sessionStorage.setItem(ORDER_SUCCESS_STORAGE_KEY, JSON.stringify(location.state));
            setOrderInfo(location.state);
        }
    }, [location.state]);

    const recommendationSeed = useMemo(() => {
        const items = orderInfo?.items || [];
        const categories = [...new Set(items.map(item => item.category).filter(Boolean))];
        const excludeIds = items.map(item => item.product_id).filter(Boolean);

        return {
            categories,
            excludeIds
        };
    }, [orderInfo]);

    useEffect(() => {
        const fetchRecommendations = async () => {
            try {
                setLoadingRecommendations(true);

                const hasSeed = recommendationSeed.categories.length > 0 || recommendationSeed.excludeIds.length > 0;
                const response = await axios.get('http://localhost:8080/products/recommendations', {
                    params: hasSeed
                        ? {
                            categories: recommendationSeed.categories.join(','),
                            excludeIds: recommendationSeed.excludeIds.join(','),
                            limit: 8
                        }
                        : {
                            limit: 8
                        }
                });

                setRecommendations(response.data.items || []);
            } catch (error) {
                console.error('Error fetching recommendations:', error);
                setRecommendations([]);
            } finally {
                setLoadingRecommendations(false);
            }
        };

        fetchRecommendations();
    }, [recommendationSeed]);

    const handleBackToShopping = () => {
        navigate('/products');
    };

    if (!orderInfo) {
        return (
            <div className="container mx-auto py-10">
                <Result
                    status="success"
                    title="Đơn hàng đã được đặt thành công"
                    subTitle="Bạn có thể tiếp tục mua sắm để xem các sản phẩm phù hợp khác."
                    extra={[
                        <Button key="products" type="primary" onClick={handleBackToShopping}>
                            Xem sản phẩm
                        </Button>
                    ]}
                />
            </div>
        );
    }

    return (
        <div className="container mx-auto py-8">
            <Result
                status="success"
                title="Đặt hàng thành công"
                subTitle={`Mã đơn hàng: #${orderInfo.orderId || 'N/A'}`}
                extra={[
                    <Button key="continue" type="primary" onClick={handleBackToShopping}>
                        Tiếp tục mua sắm
                    </Button>,
                    <Link key="profile" to="/profile">
                        <Button>Tới trang cá nhân</Button>
                    </Link>
                ]}
            />

            <Row gutter={[16, 16]} className="mb-8">
                <Col xs={24} md={8}>
                    <Card>
                        <Statistic
                            title="Tổng tiền"
                            value={new Intl.NumberFormat('vi-VN', {
                                style: 'currency',
                                currency: 'VND'
                            }).format(orderInfo.totalAmount || 0)}
                        />
                    </Card>
                </Col>
                <Col xs={24} md={8}>
                    <Card>
                        <Statistic
                            title="Số sản phẩm"
                            value={(orderInfo.items || []).reduce((total, item) => total + (item.quantity || 0), 0)}
                        />
                    </Card>
                </Col>
                <Col xs={24} md={8}>
                    <Card>
                        <Statistic
                            title="Phương thức thanh toán"
                            value={orderInfo.paymentMethod === 'bank_transfer' ? 'Chuyển khoản' : 'COD'}
                        />
                    </Card>
                </Col>
            </Row>

            <Card className="mb-8" title="Sản phẩm bạn đã đặt">
                <div className="space-y-3">
                    {(orderInfo.items || []).map(item => (
                        <div key={item.product_id} className="flex items-center justify-between gap-4 border-b pb-3 last:border-b-0 last:pb-0">
                            <div className="flex items-center gap-4">
                                <img
                                    src={item.url || '/images/placeholder-product.jpg'}
                                    alt={item.name}
                                    className="w-16 h-16 rounded object-cover"
                                />
                                <div>
                                    <Text strong>{item.name}</Text>
                                    <div className="text-gray-500">Số lượng: {item.quantity}</div>
                                </div>
                            </div>
                            <Text strong>
                                {new Intl.NumberFormat('vi-VN', {
                                    style: 'currency',
                                    currency: 'VND'
                                }).format((item.price || 0) * (item.quantity || 0))}
                            </Text>
                        </div>
                    ))}
                </div>
            </Card>

            <Divider orientation="left">Gợi ý cho bạn</Divider>

            {loadingRecommendations ? (
                <div className="text-center py-12">
                    <Spin size="large" />
                </div>
            ) : recommendations.length === 0 ? (
                <Empty
                    description="Chưa có sản phẩm gợi ý phù hợp"
                    className="py-8"
                >
                    <Button type="primary" onClick={handleBackToShopping}>
                        Xem thêm sản phẩm
                    </Button>
                </Empty>
            ) : (
                <Row gutter={[16, 24]}>
                    {recommendations.map(product => (
                        <Col
                            key={product.product_id}
                            xs={12}
                            sm={12}
                            md={8}
                            lg={6}
                            xl={6}
                            className="flex justify-center"
                        >
                            <ProductCard product={product} />
                        </Col>
                    ))}
                </Row>
            )}
        </div>
    );
}

export default OrderSuccess;